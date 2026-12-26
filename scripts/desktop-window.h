#pragma once
#include <stdbool.h>
#include <sys/types.h>

// The preview keeps using the user's default browser and its existing site storage.
bool studio_needs_install(void);
bool studio_failure(const char *message, const char *folder);
int studio_window(const char *url, const char *folder, pid_t child);
