// Compile as an isolated AppKit test bundle, with the same localized resources as the preview.
// No browser, existing window or user service is opened.
#import "../scripts/desktop-window.m"
#include <assert.h>
#include <spawn.h>
extern char **environ;

@interface TestController : StudioController
@property(copy) NSString *visited;
@end
@implementation TestController
- (void)visit:(NSString *)target { self.visited = target; }
@end

int main(int argc, char **argv) {
  @autoreleasepool {
    [NSApplication sharedApplication];
    [NSApp setActivationPolicy:NSApplicationActivationPolicyProhibited];
    NSApp.appearance = [NSAppearance appearanceNamed:getenv("NIGHT") ? NSAppearanceNameDarkAqua : NSAppearanceNameAqua];
    TestController *c = [TestController new];
    c.url = @"http://127.0.0.1:3411/benchmarks/upgrade";
    pid_t pid = 0;
    char *args[] = {"true", NULL};
    assert(posix_spawn(&pid,"/usr/bin/true",NULL,NULL,args,environ) == 0);
    c.child = pid;
    [c installMenu];
    [c buildWindow];
    [c open:nil];
    assert([c.visited isEqual:c.url]);
    [c restore:nil];
    assert([c.visited hasSuffix:@"/upgrade/portable"]);
    assert(![c applicationShouldTerminateAfterLastWindowClosed:NSApp]);
    assert([c.primary.accessibilityLabel isEqual:T(@"open")]);
    assert(![c.primary.title isEqual:@"open"]);
    NSView *view = c.window.contentView;
    [view layoutSubtreeIfNeeded];
    assert(!view.hasAmbiguousLayout);
    assert(NSContainsRect(view.bounds, view.subviews.firstObject.frame));
    assert(c.primary.frame.size.width >= c.primary.intrinsicContentSize.width-8);
    if (getenv("OUT")) {
      view = view.superview ?: view;
      NSBitmapImageRep *bitmap = [view bitmapImageRepForCachingDisplayInRect:view.bounds];
      [view cacheDisplayInRect:view.bounds toBitmapImageRep:bitmap];
      NSData *png = [bitmap representationUsingType:NSBitmapImageFileTypePNG properties:@{}];
      assert([png writeToFile:@(getenv("OUT")) atomically:YES]);
    }
    [c.window close];
    assert(!c.window.visible);
    [c applicationShouldHandleReopen:NSApp hasVisibleWindows:NO];
    assert(c.window.visible);
    [c.window setFrameOrigin:NSMakePoint(-99999,-99999)];
    [c fitScreen];
    assert(c.window.screen);
    [c checkChild];
    assert(c.offline && !c.primary.enabled && !c.restore.enabled && !c.child);
    assert([c applicationShouldTerminate:NSApp] == NSTerminateNow);
    NSLog(@"%@ · %@", T(@"open"), c.status.stringValue);
  }
}
