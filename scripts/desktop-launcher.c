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

static bool healthy(const char *url) {
  pid_t pid = 0;
  char *argv[] = {"curl", "--noproxy", "*", "-fs", "-o", "/dev/null", "--max-time", "2", (char *)url, NULL};
  int status = 0;
  if (posix_spawn(&pid, "/usr/bin/curl", NULL, NULL, argv, environ) != 0) return false;
  if (waitpid(pid, &status, 0) < 0) return false;
  return WIFEXITED(status) && WEXITSTATUS(status) == 0;
}

static void launch_url(const char *url) {
  pid_t pid = 0;
  char *argv[] = {"open", (char *)url, NULL};
  if (posix_spawn(&pid, "/usr/bin/open", NULL, NULL, argv, environ) == 0) {
    waitpid(pid, NULL, 0);
  }
}

#ifdef STUDIO_PREVIEW_MARKER
static int preview_error(int code, const char *message) {
  fprintf(stderr, "%s\n", message);
  if (!getenv("FIRST_LLM_STUDIO_NO_BROWSER")) {
    pid_t pid = 0;
    char *args[] = {"osascript", "-e", "on run argv", "-e",
      "display alert \"First LLM Studio\" message (item 1 of argv)", "-e", "end run", (char *)message, NULL};
    if (posix_spawn(&pid, "/usr/bin/osascript", NULL, NULL, args, environ) == 0) waitpid(pid, NULL, 0);
  }
  return code;
}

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

int main(void) {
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
  if (configured_data != NULL && configured_data[0] != '\0') {
    snprintf(data_dir, sizeof(data_dir), "%s", configured_data);
  } else {
    snprintf(data_dir, sizeof(data_dir), "%s/Library/Application Support/%s/observability", home, subdir);
  }
#ifdef STUDIO_PREVIEW_MARKER
  if (strspn(port,"0123456789") != strlen(port) || strlen(port)>5 || atoi(port)<1024 || atoi(port)>65535)
    return preview_error(19, "请使用 1024 至 65535 之间的端口。");
  if (strncmp(data_dir,"/Volumes/",9)==0) {
    char volume[4096];
    snprintf(volume,sizeof(volume),"%s",data_dir);
    char *slash = strchr(volume+9,'/');
    if (slash) *slash=0;
    if (access(volume,F_OK)!=0) return preview_error(15,"原外置盘未挂载，请接回并核对目录后再打开。");
  }
  if (data_dir[0]!='/' || mkdir_recursive(data_dir)!=0 || access(data_dir,R_OK|W_OK|X_OK)!=0)
    return preview_error(15,"无法写入预览数据。请检查目录权限或为 FIRST_LLM_PREVIEW_DATA_DIR 指定独立可写目录。");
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
  char marker[256];
  snprintf(marker,sizeof(marker),"http://127.0.0.1:%s/%s",port,STUDIO_PREVIEW_MARKER);
  if (!port_available(atoi(port))) {
    int previous = 0;
    FILE *pid = fopen(pid_path, "r");
    if (pid != NULL) {
      if (fscanf(pid, "%d", &previous) != 1) previous = 0;
      fclose(pid);
    }
    if (previous <= 1 || kill(previous, 0) != 0 || !healthy(marker))
      return preview_error(19,"端口已占用。请退出冲突服务，或设置 FIRST_LLM_STUDIO_PORT 后重新启动。");
  }
  const char *health_url = marker;
#else
  const char *health_url = url;
#endif
  snprintf(log_path, sizeof(log_path), "%s/desktop-server.log", data_dir);
  snprintf(manifest_path, sizeof(manifest_path), "%s/data/desktop-release-manifest.json", app_dir);

  if (!healthy(health_url)) {
    FILE *log = fopen(log_path, "a");
    if (log == NULL) return 16;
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
    pid_t server_pid = 0;
    int spawned = posix_spawn(&server_pid, node_bin, &actions, NULL, argv, environ);
    posix_spawn_file_actions_destroy(&actions);
    fclose(log);
    if (spawned != 0) return 17;

    FILE *pid_file = fopen(pid_path, "w");
    if (pid_file != NULL) {
      fprintf(pid_file, "%d\n", server_pid);
      fclose(pid_file);
    }
    for (int attempt = 0; attempt < 120 && !healthy(health_url); attempt++) usleep(250000);
  }

#ifdef STUDIO_PREVIEW_MARKER
  if (!healthy(health_url)) return preview_error(18,"预览服务未启动。请核对归档摘要、重新解压到新目录，并查看预览目录中的 desktop-server.log。");
#else
  if (!healthy(health_url)) return 18;
#endif
  const char *no_browser = getenv("FIRST_LLM_STUDIO_NO_BROWSER");
  if (no_browser == NULL || strcmp(no_browser, "1") != 0) launch_url(url);
  return 0;
}
