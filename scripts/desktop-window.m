#import <AppKit/AppKit.h>
#include <sys/wait.h>
#include "desktop-window.h"

static NSString *T(NSString *key) {
  return [NSBundle.mainBundle localizedStringForKey:key value:nil table:nil];
}

static void foreground(void) {
  [NSApplication sharedApplication];
  [NSApp setActivationPolicy:NSApplicationActivationPolicyRegular];
  [NSApp activateIgnoringOtherApps:YES];
}

bool studio_needs_install(void) {
  @autoreleasepool {
    NSURL *bundle = NSBundle.mainBundle.bundleURL;
    NSNumber *readonly = nil;
    [bundle getResourceValue:&readonly forKey:NSURLVolumeIsReadOnlyKey error:nil];
    return readonly.boolValue || [bundle.path containsString:@"/AppTranslocation/"];
  }
}

// Only expose the closest existing parent in Finder. Never grant permissions or move files.
bool studio_failure(const char *message, const char *folder) {
  @autoreleasepool {
    foreground();
    NSAlert *alert = [NSAlert new];
    alert.messageText = @"First LLM Studio";
    alert.informativeText = @(message);
    [alert addButtonWithTitle:T(@"close")];
    if (folder) [alert addButtonWithTitle:T(@"finder")];
    [alert addButtonWithTitle:T(@"retry")];
    NSModalResponse action = [alert runModal];
    if (folder && action == NSAlertSecondButtonReturn) {
      NSString *path = @(folder);
      BOOL dir = NO;
      while (path.length > 1 && !([NSFileManager.defaultManager fileExistsAtPath:path isDirectory:&dir] && dir))
        path = path.stringByDeletingLastPathComponent;
      if (path.length > 1) [NSWorkspace.sharedWorkspace openURL:[NSURL fileURLWithPath:path]];
    }
    return action == (folder ? NSAlertThirdButtonReturn : NSAlertSecondButtonReturn);
  }
}

static NSTextField *label(NSString *value, CGFloat size, NSFontWeight weight, NSColor *ink) {
  NSTextField *field = [NSTextField labelWithString:value];
  field.font = [NSFont systemFontOfSize:size weight:weight];
  field.textColor = ink;
  return field;
}

static NSStackView *stack(NSArray<NSView *> *views, BOOL row, CGFloat gap) {
  NSStackView *s = [NSStackView stackViewWithViews:views];
  s.orientation = row ? NSUserInterfaceLayoutOrientationHorizontal : NSUserInterfaceLayoutOrientationVertical;
  s.alignment = row ? NSLayoutAttributeCenterY : NSLayoutAttributeLeading;
  s.spacing = gap;
  return s;
}

@interface StudioController : NSObject <NSApplicationDelegate, NSWindowDelegate>
@property(strong) NSWindow *window;
@property(copy) NSString *url;
@property(copy) NSString *folder;
@property(strong) NSTextField *status;
@property(strong) NSImageView *connection;
@property(strong) NSButton *primary;
@property(strong) NSButton *restore;
@property pid_t child;
@property BOOL offline;
@end

@implementation StudioController
- (NSButton *)button:(NSString *)key symbol:(NSString *)symbol action:(SEL)action {
  NSButton *b = [NSButton buttonWithTitle:T(key) target:self action:action];
  b.image = [NSImage imageWithSystemSymbolName:symbol accessibilityDescription:nil];
  b.imagePosition = NSImageLeading;
  b.controlSize = NSControlSizeLarge;
  b.bezelStyle = NSBezelStyleRounded;
  b.accessibilityLabel = T(key);
  return b;
}

- (void)menuItem:(NSMenu *)menu key:(NSString *)key shortcut:(NSString *)shortcut action:(SEL)sel {
  [menu addItemWithTitle:T(key) action:sel keyEquivalent:shortcut].target = self;
}

- (void)installMenu {
  NSMenu *bar = [NSMenu new];
  NSMenu *app = [[NSMenu alloc] initWithTitle:@"First LLM Studio"];
  NSMenu *win = [[NSMenu alloc] initWithTitle:T(@"window")];
  [bar addItemWithTitle:@"" action:nil keyEquivalent:@""].submenu = app;
  [bar addItemWithTitle:@"" action:nil keyEquivalent:@""].submenu = win;
  [self menuItem:app key:@"open" shortcut:@"o" action:@selector(open:)];
  [self menuItem:app key:@"restore" shortcut:@"r" action:@selector(restore:)];
  [app addItem:NSMenuItem.separatorItem];
  [app addItemWithTitle:T(@"hide") action:@selector(hide:) keyEquivalent:@"h"];
  [app addItemWithTitle:T(@"quit") action:@selector(terminate:) keyEquivalent:@"q"];
  [win addItemWithTitle:T(@"minimize") action:@selector(performMiniaturize:) keyEquivalent:@"m"];
  [win addItemWithTitle:T(@"close") action:@selector(performClose:) keyEquivalent:@"w"];
  [win addItem:NSMenuItem.separatorItem];
  [self menuItem:win key:@"show" shortcut:@"1" action:@selector(show:)];
  NSApp.mainMenu = bar;
  NSApp.windowsMenu = win;
}

- (void)buildWindow {
  NSWindow *w = [[NSWindow alloc] initWithContentRect:NSMakeRect(0,0,488,282)
      styleMask:NSWindowStyleMaskTitled | NSWindowStyleMaskMiniaturizable | NSWindowStyleMaskClosable
      backing:NSBackingStoreBuffered defer:NO];
  self.window = w;
  w.title = @"First LLM Studio";
  w.releasedWhenClosed = NO;
  w.delegate = self;
  w.titlebarAppearsTransparent = YES;
  NSImageView *icon = [NSImageView imageViewWithImage:NSApp.applicationIconImage];
  [icon.widthAnchor constraintEqualToConstant:64].active = YES;
  [icon.heightAnchor constraintEqualToConstant:64].active = YES;
  NSBundle *bundle = NSBundle.mainBundle;
  NSString *version = [NSString stringWithFormat:@"%@ %@   ·   %@", T(@"preview"),
      [bundle objectForInfoDictionaryKey:@"CFBundleShortVersionString"],
      [bundle objectForInfoDictionaryKey:@"StudioBuild"]];
  NSTextField *idLabel = label(version, 12, NSFontWeightRegular, NSColor.secondaryLabelColor);
  idLabel.selectable = YES;
  self.status = label(T(@"online"), 21, NSFontWeightSemibold, NSColor.labelColor);
  NSStackView *title = stack(@[icon, stack(@[self.status, idLabel], NO, 5)], YES, 12);
  NSBox *line = [NSBox new];
  line.boxType = NSBoxSeparator;
  NSURL *url = [NSURL URLWithString:self.url];
  NSTextField *endpoint = label([NSString stringWithFormat:@"%@:%@", url.host, url.port], 13,
                                 NSFontWeightMedium, NSColor.labelColor);
  endpoint.selectable = YES;
  endpoint.font = [NSFont monospacedDigitSystemFontOfSize:13 weight:NSFontWeightMedium];
  NSButton *folder = [self button:@"data" symbol:@"folder" action:@selector(folder:)];
  folder.controlSize = NSControlSizeRegular;
  NSImageView *connection = [NSImageView imageViewWithImage:[NSImage imageWithSystemSymbolName:@"checkmark.circle.fill" accessibilityDescription:nil]];
  connection.contentTintColor = NSColor.systemGreenColor;
  self.connection = connection;
  NSStackView *service = stack(@[connection, endpoint, [NSView new], folder], YES, 8);
  NSTextField *hint = [NSTextField wrappingLabelWithString:T(self.child ? @"hint" : @"attached")];
  hint.textColor = NSColor.secondaryLabelColor;
  hint.font = [NSFont systemFontOfSize:13];
  self.primary = [self button:@"open" symbol:@"arrow.up.forward.app" action:@selector(open:)];
  self.primary.keyEquivalent = @"\r";
  self.restore = [self button:@"restore" symbol:@"arrow.down.doc" action:@selector(restore:)];
  NSStackView *actions = stack(@[self.restore, self.primary], YES, 10);
  actions.distribution = NSStackViewDistributionFillEqually;
  NSStackView *root = stack(@[title, line, service, hint, actions], NO, 14);
  root.translatesAutoresizingMaskIntoConstraints = NO;
  [w.contentView addSubview:root];
  for (NSView *item in @[line, service, hint, actions]) [item.widthAnchor constraintEqualToAnchor:root.widthAnchor].active = YES;
  [NSLayoutConstraint activateConstraints:@[
    [root.leadingAnchor constraintEqualToAnchor:w.contentView.leadingAnchor constant:26],
    [root.trailingAnchor constraintEqualToAnchor:w.contentView.trailingAnchor constant:-26],
    [root.centerYAnchor constraintEqualToAnchor:w.contentView.centerYAnchor constant:-4],
  ]];
  [w center];
  [w setFrameAutosaveName:@"StudioControl"];
  [self fitScreen];
  [w.contentView layoutSubtreeIfNeeded];
}

- (void)fitScreen {
  if (!self.window.screen) [self.window center];
  NSScreen *screen = self.window.screen ?: NSScreen.mainScreen;
  if (screen) [self.window setFrame:[self.window constrainFrameRect:self.window.frame toScreen:screen] display:YES];
}
- (void)applicationDidChangeScreenParameters:(NSNotification *)notification { [self fitScreen]; }
- (void)show:(id)sender {
  if (self.window.miniaturized) [self.window deminiaturize:nil];
  [self fitScreen];
  [self.window makeKeyAndOrderFront:nil];
}
- (BOOL)applicationShouldHandleReopen:(NSApplication *)app hasVisibleWindows:(BOOL)flag {
  [self show:nil];
  return NO;
}
- (BOOL)applicationShouldTerminateAfterLastWindowClosed:(NSApplication *)app { return NO; }
- (void)open:(id)sender { [self visit:self.url]; }
- (void)restore:(id)sender { [self visit:[self.url stringByAppendingString:@"/portable"]]; }
- (void)visit:(NSString *)target {
  if (self.offline) return;
  if (![NSWorkspace.sharedWorkspace openURL:[NSURL URLWithString:target]]) {
    NSAlert *alert = [NSAlert new];
    alert.messageText = T(@"browser");
    NSTextField *address = [NSTextField labelWithString:target];
    address.selectable = YES;
    [address sizeToFit];
    alert.accessoryView = address;
    [alert runModal];
  }
}
- (void)folder:(id)sender { [NSWorkspace.sharedWorkspace openURL:[NSURL fileURLWithPath:self.folder]]; }
- (BOOL)validateMenuItem:(NSMenuItem *)item {
  return !self.offline || (item.action != @selector(open:) && item.action != @selector(restore:));
}
- (void)checkChild {
  // Only a child that has not been reaped can be stopped on quit. A reused PID is not ownership.
  if (!self.child) return;
  pid_t exited = waitpid(self.child, NULL, WNOHANG);
  if (exited == 0 || (exited < 0 && errno == EINTR)) return;
  self.child = 0;
  self.offline = YES;
  self.connection.image = [NSImage imageWithSystemSymbolName:@"exclamationmark.circle.fill" accessibilityDescription:nil];
  self.connection.contentTintColor = NSColor.systemOrangeColor;
  self.status.stringValue = T(@"offline");
  self.primary.enabled = self.restore.enabled = NO;
  [self show:nil];
}
- (NSApplicationTerminateReply)applicationShouldTerminate:(NSApplication *)sender {
  [self checkChild];
  if (!self.child) return NSTerminateNow;
  NSAlert *alert = [NSAlert new];
  alert.messageText = T(@"stop");
  alert.informativeText = T(@"stopDetail");
  [alert addButtonWithTitle:T(@"cancel")];
  [alert addButtonWithTitle:T(@"quit")];
  if ([alert runModal] != NSAlertSecondButtonReturn) return NSTerminateCancel;
  if (self.child && waitpid(self.child, NULL, WNOHANG) == 0) kill(self.child, SIGTERM);
  return NSTerminateNow;
}
- (void)applicationDidFinishLaunching:(NSNotification *)note {
  [self installMenu];
  [self buildWindow];
  [self show:nil];
  [NSTimer scheduledTimerWithTimeInterval:2 repeats:YES block:^(NSTimer *timer){
    [self checkChild];
  }];
  [self open:nil];
}
@end

int studio_window(const char *url, const char *folder, pid_t child) {
  @autoreleasepool {
    foreground();
    __attribute__((objc_precise_lifetime)) StudioController *controller = [StudioController new];
    controller.url = @(url);
    controller.folder = @(folder);
    controller.child = child;
    NSApp.delegate = controller;
    [NSApp run];
    return 0;
  }
}
