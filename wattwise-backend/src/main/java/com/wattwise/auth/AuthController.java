package com.wattwise.auth;

import java.time.Duration;
import java.util.Map;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseCookie;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.CookieValue;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

@RestController
@RequestMapping("/api/v1/auth")
public class AuthController {

    private final AuthService authService;
    private final boolean cookieSecure;
    private final String sameSite;

    public AuthController(
            AuthService authService,
            @Value("${app.security.jwt.refresh-cookie-secure:false}")
            boolean cookieSecure,
            @Value("${app.security.jwt.refresh-cookie-same-site:Lax}")
            String sameSite
    ) {
        this.authService = authService;
        this.cookieSecure = cookieSecure;
        this.sameSite = sameSite;
    }

    public record RegisterRequest(
            @NotBlank(message = "Full name is required")
            @Size(max = 120, message = "Full name must be 120 characters or fewer")
            String fullName,
            @NotBlank(message = "Email is required")
            @Email(message = "Enter a valid email address")
            @Size(max = 255, message = "Email must be 255 characters or fewer")
            String email,
            @NotBlank(message = "Password is required")
            @Size(min = 12, max = 72, message = "Password must be between 12 and 72 characters")
            String password
    ) {}

    public record LoginRequest(
            @NotBlank @Email String email,
            @NotBlank String password
    ) {}

    public record AuthResponse(
            String userId,
            String email,
            String accessToken,
            String tokenType,
            long expiresIn
    ) {}

    @PostMapping("/register")
    public ResponseEntity<AuthResponse> register(
            @Valid @RequestBody RegisterRequest request
    ) {
        AuthService.TokenPair pair = authService.register(
                request.fullName(),
                request.email(),
                request.password()
        );

        return authResponse(pair);
    }

    @PostMapping("/login")
    public ResponseEntity<AuthResponse> login(
            @Valid @RequestBody LoginRequest request
    ) {
        AuthService.TokenPair pair = authService.login(
                request.email(),
                request.password()
        );

        return authResponse(pair);
    }

    @PostMapping("/refresh")
    public ResponseEntity<AuthResponse> refresh(
            @CookieValue(
                    name = "wattwise_refresh",
                    required = false
            ) String refreshToken,
            @RequestHeader("X-Refresh-Request") String refreshHeader
    ) {
        if (!"true".equalsIgnoreCase(refreshHeader)) {
            return ResponseEntity.badRequest().build();
        }

        return authResponse(authService.refresh(refreshToken));
    }

    @PostMapping("/logout")
    public ResponseEntity<Map<String, String>> logout(
            @CookieValue(
                    name = "wattwise_refresh",
                    required = false
            ) String refreshToken,
            @RequestHeader("X-Refresh-Request") String refreshHeader
    ) {
        if (!"true".equalsIgnoreCase(refreshHeader)) {
            return ResponseEntity.badRequest().build();
        }

        authService.logout(refreshToken);

        ResponseCookie cookie = refreshCookie("", Duration.ZERO);

        return ResponseEntity.ok()
                .header(HttpHeaders.SET_COOKIE, cookie.toString())
                .body(Map.of("message", "Logged out successfully"));
    }

    private ResponseEntity<AuthResponse> authResponse(
            AuthService.TokenPair pair
    ) {
        ResponseCookie cookie = refreshCookie(
                pair.refreshToken(),
                Duration.ofDays(7)
        );

        AuthResponse body = new AuthResponse(
                pair.userId().toString(),
                pair.email(),
                pair.accessToken(),
                "Bearer",
                pair.expiresIn()
        );

        return ResponseEntity.ok()
                .header(HttpHeaders.SET_COOKIE, cookie.toString())
                .body(body);
    }

    private ResponseCookie refreshCookie(String value, Duration maxAge) {
        return ResponseCookie.from("wattwise_refresh", value)
                .httpOnly(true)
                .secure(cookieSecure)
                .sameSite(sameSite)
                .path("/api/v1/auth")
                .maxAge(maxAge)
                .build();
    }
}