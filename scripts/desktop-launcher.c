#include <CoreFoundation/CoreFoundation.h>
#include <mach-o/dyld.h>
#include <signal.h>
#include <arpa/inet.h>
#include <sys/socket.h>
#include <errno.h>
#include <spawn.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/types.h>
#include <sys/wait.h>
#include <unistd.h>

extern char **environ;

#ifdef STUDIO_PREVIEW_MARKER
#include <libproc.h>
#include <fcntl.h>
#include <time.h>
#include "desktop-window.h"
static const char *repair_folder;
static char **launch_args;

// Record only fixed stages and numeric observations. Never copy a command, path,
// request, server log line, or environment variable into the failure summary.
static struct {
  const char *folder, *stage;
  long long started, spawn_ms, first_http_ms;
  int port, attempts, http_status, spawn_error, child_exit, child_signal;
} startup = {.child_exit = -1, .spawn_ms = -1, .first_http_ms = -1};

static long long monotonic_ms(void) {
  struct timespec ts;
  clock_gettime(CLOCK_MONOTONIC, &ts);
  return (long long)ts.tv_sec * 1000 + ts.tv_nsec / 1000000;
}

static void save_startup(int code) {
  if (!startup.folder) return;
  char path[4096], pending[4096];
  snprintf(path, sizeof(path), "%s/desktop-startup-%s.json", startup.folder, code ? "failure" : "ready");
  snprintf(pending, sizeof(pending), "%s/.startup.XXXXXX", startup.folder);
  int fd = mkstemp(pending);
  if (fd < 0) return;
  int bytes = dprintf(fd, "{\"schema\":1,\"stage\":\"%s\",\"port\":%d,\"launcherExit\":%d,"
    "\"elapsedMs\":%lld,\"spawnMs\":%lld,\"firstHttpMs\":%lld,\"attempts\":%d,\"lastHttp\":%d,"
    "\"spawnError\":%d,\"childExit\":%d,\"childSignal\":%d}\n",
    startup.stage, startup.port, code, monotonic_ms()-startup.started,
    startup.spawn_ms, startup.first_http_ms, startup.attempts, startup.http_status,
    startup.spawn_error, startup.child_exit, startup.child_signal);
  if (close(fd) || bytes < 0 || rename(pending, path)) unlink(pending);
}

// Require an actual 200 for the build marker. Redirects and error pages must
// never open an unrelated browser destination or count as service readiness.
static bool preview_ready(const char *url) {
  startup.attempts++;
  startup.http_status = 0;
  int out[2];
  if (pipe(out)) return false;
  char *args[] = {"curl", "-q", "--noproxy", "*", "-s", "-o", "/dev/null",
                  "--max-time", "2", "-w", "%{http_code}", (char *)url, NULL};
  posix_spawn_file_actions_t actions;
  if (posix_spawn_file_actions_init(&actions) != 0) {
    close(out[0]); close(out[1]);
    return false;
  }
  pid_t pid = 0;
  int failed = posix_spawn_file_actions_adddup2(&actions, out[1], STDOUT_FILENO) ||
               posix_spawn(&pid, "/usr/bin/curl", &actions, NULL, args, environ);
  posix_spawn_file_actions_destroy(&actions);
  close(out[1]);
  int status = 0;
  pid_t waited = -1;
  if (!failed) {
    do { waited = waitpid(pid, &status, 0); } while (waited < 0 && errno == EINTR);
  }
  char http[4] = {0};
  ssize_t length = failed ? 0 : read(out[0], http, 3);
  close(out[0]);
  if (failed || waited != pid || !WIFEXITED(status) || WEXITSTATUS(status) || length != 3)
    return false;
  startup.http_status = atoi(http);
  if (startup.http_status && startup.first_http_ms < 0)
    startup.first_http_ms = monotonic_ms()-startup.started;
  return startup.http_status == 200;
}

static bool child_alive(pid_t child) {
  int status;
  pid_t done;
  do { done = waitpid(child, &status, WNOHANG); } while (done < 0 && errno == EINTR);
  if (!done) return true;
  startup.stage = "child-exit";
  if (done == child && WIFEXITED(status)) startup.child_exit = WEXITSTATUS(status);
  if (done == child && WIFSIGNALED(status)) startup.child_signal = WTERMSIG(status);
  return false;
}
#endif

static int mkdir_recursive(const char *path) {
  char buffer[4096];
  size_t length = strlen(path);
  if (length == 0 || length >= sizeof(buffer)) return -1;
  memcpy(buffer, path, length + 1);
  for (char *cursor = buffer + 1; *cursor; cursor++) {
    if (*cursor != '/') continue;
    *cursor = '\0';
    if (mkdir(buffer, 0755) != 0 && access(buffer, F_OK) != 0) return -1;
    *cursor = '/';
  }
  if (mkdir(buffer, 0755) != 0 && access(buffer, F_OK) != 0) return -1;
  return 0;
}

#ifndef STUDIO_PREVIEW_MARKER
static bool healthy(const char *url) {
  pid_t pid = 0;
  char *argv[] = {"curl", "-q", "--noproxy", "*", "-fs", "-o", "/dev/null", "--max-time", "2", (char *)url, NULL};
  int status = 0;
  if (posix_spawn(&pid, "/usr/bin/curl", NULL, NULL, argv, environ) != 0) return false;
  if (waitpid(pid, &status, 0) < 0) return false;
  return WIFEXITED(status) && WEXITSTATUS(status) == 0;
}

static bool launch_url(const char *url) {
  pid_t pid = 0;
  int status = 0;
  char *argv[] = {"open", (char *)url, NULL};
  if (posix_spawn(&pid, "/usr/bin/open", NULL, NULL, argv, environ) != 0) return false;
  return waitpid(pid, &status, 0) == pid && WIFEXITED(status) && WEXITSTATUS(status) == 0;
}

#endif

static bool no_browser(void) {
  const char *value = getenv("FIRST_LLM_STUDIO_NO_BROWSER");
  return value && strcmp(value, "1") == 0;
}

// CFBundle resolves the preferred macOS language before the browser can load.
static int launch_error(int code, CFStringRef key, const char *url) {
#ifdef STUDIO_PREVIEW_MARKER
  save_startup(code);
  if (CFEqual(key, CFSTR("service"))) key = CFSTR("previewService");
#endif
  char message[1536] = "Unable to open First LLM Studio.";
  CFBundleRef app = CFBundleGetMainBundle();
  if (app) {
    CFStringRef text = CFBundleCopyLocalizedString(app, key, NULL, NULL);
    if (text) {
      CFStringGetCString(text, message, sizeof(message), kCFStringEncodingUTF8);
      CFRelease(text);
    }
  }
  if (url) {
    size_t used = strlen(message);
    snprintf(message + used, sizeof(message) - used, "\n%s", url);
  }
  fprintf(stderr, "%s\n", message);
  if (!no_browser()) {
#ifdef STUDIO_PREVIEW_MARKER
    if (studio_failure(message, repair_folder)) execv(launch_args[0], launch_args);
#else
    pid_t pid = 0;
    char *args[] = {"osascript", "-e", "on run argv", "-e",
      "display alert \"First LLM Studio\" message (item 1 of argv)", "-e", "end run", message, NULL};
    if (posix_spawn(&pid, "/usr/bin/osascript", NULL, NULL, args, environ) == 0) waitpid(pid, NULL, 0);
#endif
  }
  return code;
}

#ifdef STUDIO_PREVIEW_MARKER
static bool port_available(int port) {
  int fd = socket(AF_INET, SOCK_STREAM, 0);
  if (fd < 0) return false;
  // Allow a just-closed connection in TIME_WAIT but never share a live listener.
  int reuse = 1;
  (void)setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &reuse, sizeof(reuse));
  struct sockaddr_in addr = { .sin_family = AF_INET, .sin_port = htons(port),
    .sin_addr = { .s_addr = htonl(INADDR_LOOPBACK) } };
  bool ok = bind(fd, (struct sockaddr *)&addr, sizeof(addr)) == 0 && listen(fd, 1) == 0;
  close(fd);
  return ok;
}
#endif

int main(int argc, char **argv) {
#ifdef STUDIO_PREVIEW_MARKER
  startup.started = monotonic_ms();
  launch_args = argv;
  if (!no_browser() && studio_needs_install()) {
    repair_folder = "/Applications";
    return launch_error(21, CFSTR("install"), NULL);
  }
#endif
  char executable[4096];
  uint32_t executable_size = sizeof(executable);
  if (_NSGetExecutablePath(executable, &executable_size) != 0) return 10;

  char resolved[4096];
  if (realpath(executable, resolved) == NULL) return 11;
  char *macos = strrchr(resolved, '/');
  if (macos == NULL) return 12;
  *macos = '\0';
  char *contents = strrchr(resolved, '/');
  if (contents == NULL) return 13;
  *contents = '\0';

  char app_dir[4096];
  char node_bin[4096];
  snprintf(app_dir, sizeof(app_dir), "%s/Resources/app", resolved);
  snprintf(node_bin, sizeof(node_bin), "%s/Resources/runtime/bin/node", resolved);

  const char *home = getenv("HOME");
#ifdef STUDIO_PREVIEW_MARKER
  const char *configured_data = getenv("FIRST_LLM_PREVIEW_DATA_DIR");
  const char *subdir = "First LLM Studio Preview";
  const char *default_port = "3411";
  const char *route = "/benchmarks/upgrade";
#else
  const char *configured_data = getenv("LOCAL_AGENT_DATA_DIR");
  const char *subdir = "local-agent-lab";
  const char *default_port = "3011";
  const char *route = "/agent";
#endif
  const char *port = getenv("FIRST_LLM_STUDIO_PORT");
  if (home == NULL || home[0] == '\0') return 14;
  if (port == NULL || port[0] == '\0') port = default_port;

  char data_dir[4096];
  if ((configured_data && strlen(configured_data) >= sizeof(data_dir)-64) || strlen(home) >= sizeof(data_dir)-160)
    return launch_error(15, CFSTR("folder"), NULL);
  if (configured_data != NULL && configured_data[0] != '\0') {
    snprintf(data_dir, sizeof(data_dir), "%s", configured_data);
  } else {
    snprintf(data_dir, sizeof(data_dir), "%s/Library/Application Support/%s/observability", home, subdir);
  }
#ifdef STUDIO_PREVIEW_MARKER
  if (strspn(port,"0123456789") != strlen(port) || strlen(port)>5 || atoi(port)<1024 || atoi(port)>65535)
    return launch_error(19, CFSTR("port"), NULL);
  if (strncmp(data_dir,"/Volumes/",9)==0) {
    char volume[4096];
    snprintf(volume,sizeof(volume),"%s",data_dir);
    char *slash = strchr(volume+9,'/');
    if (slash) *slash=0;
    if (access(volume,F_OK)!=0) return launch_error(15, CFSTR("drive"), NULL);
  }
  if (data_dir[0]!='/') return launch_error(15, CFSTR("folder"), NULL);
  repair_folder = data_dir;
  if (mkdir_recursive(data_dir)!=0 || access(data_dir,R_OK|W_OK|X_OK)!=0)
    return launch_error(15, CFSTR("folder"), data_dir);
  // access(2) alone misses read-only mounts, storage quotas and macOS privacy restrictions.
  char probe[4096];
  snprintf(probe, sizeof(probe), "%s/.studio-check.XXXXXX", data_dir);
  int probe_fd = mkstemp(probe);
  if (probe_fd < 0)
    return launch_error(15, errno == ENOSPC || errno == EDQUOT ? CFSTR("space") : CFSTR("folder"), data_dir);
  bool writable = unlink(probe) == 0 && write(probe_fd, "1", 1) == 1;
  int failure = errno;
  if (close(probe_fd) != 0 || !writable)
    return launch_error(15, failure == ENOSPC || failure == EDQUOT ? CFSTR("space") : CFSTR("folder"), data_dir);
  repair_folder = NULL;
#else
  if (mkdir_recursive(data_dir) != 0) return 15;
#endif

  char url[256];
  char log_path[4096];
  char pid_path[4096];
  char manifest_path[4096];
  snprintf(pid_path, sizeof(pid_path), "%s/desktop-server.pid", data_dir);
  snprintf(url, sizeof(url), "http://127.0.0.1:%s%s", port, route);
#ifdef STUDIO_PREVIEW_MARKER
  startup.port = atoi(port);
  startup.folder = data_dir;
  startup.stage = "port";
  char marker[256];
  snprintf(marker,sizeof(marker),"http://127.0.0.1:%s/%s",port,STUDIO_PREVIEW_MARKER);
  bool reuse = !port_available(atoi(port));
  if (reuse) {
    int previous = 0;
    FILE *pid = fopen(pid_path, "r");
    if (pid != NULL) {
      if (fscanf(pid, "%d", &previous) != 1) previous = 0;
      fclose(pid);
    }
    char running[PROC_PIDPATHINFO_MAXSIZE] = {0};
    if (previous <= 1 || proc_pidpath(previous, running, sizeof(running)) <= 0 ||
        !strstr(running, ".app/Contents/Resources/runtime/bin/node"))
      return launch_error(19, CFSTR("busy"), NULL);
    startup.stage = "previous";
    if (strcmp(running, node_bin) != 0 || !preview_ready(marker)) {
      repair_folder = data_dir;
      return launch_error(22, CFSTR("previous"), NULL);
    }
  }
  startup.stage = reuse ? "attached" : "log";
#else
  const char *health_url = url;
#endif
  snprintf(log_path, sizeof(log_path), "%s/desktop-server.log", data_dir);
  snprintf(manifest_path, sizeof(manifest_path), "%s/data/desktop-release-manifest.json", app_dir);

  pid_t server_pid = 0;
#ifdef STUDIO_PREVIEW_MARKER
  repair_folder = data_dir;
  if (!reuse) {
    int fd = open(log_path, O_WRONLY | O_CREAT | O_APPEND | O_NOFOLLOW, 0600);
    FILE *log = fd < 0 ? NULL : fdopen(fd, "a");
#else
  if (!healthy(health_url)) {
    FILE *log = fopen(log_path, "a");
#endif
    if (log == NULL) return launch_error(16, CFSTR("folder"), NULL);
    int output_fd = fileno(log);
    posix_spawn_file_actions_t actions;
    posix_spawn_file_actions_init(&actions);
    posix_spawn_file_actions_adddup2(&actions, output_fd, STDOUT_FILENO);
    posix_spawn_file_actions_adddup2(&actions, output_fd, STDERR_FILENO);

    setenv("PORT", port, 1);
    setenv("HOSTNAME", "127.0.0.1", 1);
    setenv("LOCAL_AGENT_DATA_DIR", data_dir, 1);
    setenv("FIRST_LLM_DESKTOP_RELEASE_MANIFEST", manifest_path, 1);

    char server_path[4096];
    snprintf(server_path, sizeof(server_path), "%s/server.js", app_dir);
    char *argv[] = {node_bin, server_path, NULL};
    int spawned = posix_spawn(&server_pid, node_bin, &actions, NULL, argv, environ);
    posix_spawn_file_actions_destroy(&actions);
    fclose(log);
#ifdef STUDIO_PREVIEW_MARKER
    startup.stage = "spawn";
    startup.spawn_error = spawned;
    startup.spawn_ms = monotonic_ms()-startup.started;
#endif
    if (spawned != 0) return launch_error(17, CFSTR("service"), NULL);

#ifdef STUDIO_PREVIEW_MARKER
    startup.stage = "pid";
    int pid_fd = open(pid_path, O_WRONLY | O_CREAT | O_TRUNC | O_NOFOLLOW, 0600);
    FILE *pid_file = pid_fd < 0 ? NULL : fdopen(pid_fd, "w");
    if (!pid_file) {
      kill(server_pid, SIGTERM);
      return launch_error(16, CFSTR("folder"), data_dir);
    }
#else
    FILE *pid_file = fopen(pid_path, "w");
#endif
    if (pid_file != NULL) {
      int written = fprintf(pid_file, "%d\n", server_pid);
      if (fclose(pid_file) != 0 || written < 0) {
        kill(server_pid, SIGTERM);
        return launch_error(16, CFSTR("folder"), data_dir);
      }
    }
#ifdef STUDIO_PREVIEW_MARKER
    // One positive probe followed by a transient miss used to kill a healthy
    // service immediately. Retry within a single monotonic startup budget.
    long long deadline = monotonic_ms() + 45000;
    int consecutive = 0;
    do {
      if (!child_alive(server_pid)) return launch_error(18, CFSTR("service"), NULL);
      consecutive = preview_ready(marker) ? consecutive + 1 : 0;
      if (!child_alive(server_pid)) return launch_error(18, CFSTR("service"), NULL);
      if (consecutive >= 2) break;
      usleep(consecutive ? 100000 : 250000);
    } while (monotonic_ms() < deadline);
    if (consecutive < 2) {
      startup.stage = "timeout";
      if (child_alive(server_pid)) kill(server_pid, SIGTERM);
      return launch_error(18, CFSTR("timeout"), NULL);
    }
    startup.stage = "ready";
  }
  save_startup(0);
#else
    for (int attempt = 0; attempt < 120 && !healthy(health_url); attempt++) {
      if (waitpid(server_pid, NULL, WNOHANG) != 0) return launch_error(18, CFSTR("service"), NULL);
      usleep(250000);
    }
  }

  if (!healthy(health_url)) {
    if (server_pid > 0 && waitpid(server_pid,NULL,WNOHANG)==0) kill(server_pid, SIGTERM);
    return launch_error(18, CFSTR("service"), NULL);
  }
#endif
#ifdef STUDIO_PREVIEW_MARKER
  if (!no_browser()) return studio_window(url, data_dir, server_pid);
#else
  if (!no_browser() && !launch_url(url)) return launch_error(20, CFSTR("browser"), url);
#endif
  return 0;
}
