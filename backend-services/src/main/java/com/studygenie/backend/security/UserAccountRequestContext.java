package com.studygenie.backend.security;

import com.studygenie.backend.service.auth.UserAccount;

/**
 * Request-scoped holder so an authenticated UserAccount loaded by JwtAuthenticationFilter
 * can be reused within the same HTTP request (e.g. GET /api/auth/me) without a second DB round trip.
 */
public final class UserAccountRequestContext {

    private static final ThreadLocal<UserAccount> CURRENT = new ThreadLocal<>();

    private UserAccountRequestContext() {}

    public static void set(UserAccount userAccount) {
        if (userAccount == null) {
            CURRENT.remove();
        } else {
            CURRENT.set(userAccount);
        }
    }

    public static UserAccount getIfMatching(Long userId) {
        UserAccount cached = CURRENT.get();
        if (cached != null && userId != null && userId.equals(cached.id())) {
            return cached;
        }
        return null;
    }

    public static void clear() {
        CURRENT.remove();
    }
}
