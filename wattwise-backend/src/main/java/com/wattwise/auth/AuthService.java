package com.wattwise.auth;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.Base64;
import java.util.HexFormat;
import java.util.UUID;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class AuthService {

    private final JdbcTemplate jdbc;
    private final PasswordEncoder passwordEncoder;
    private final AuthenticationManager authenticationManager;
    private final JwtService jwtService;
    private final long refreshDays;

    private final SecureRandom secureRandom = new SecureRandom();

    public AuthService(
            JdbcTemplate jdbc,
            PasswordEncoder passwordEncoder,
            AuthenticationManager authenticationManager,
            JwtService jwtService,
            @Value("${app.security.jwt.refresh-token-days:7}")
            long refreshDays
    ) {
        this.jdbc = jdbc;
        this.passwordEncoder = passwordEncoder;
        this.authenticationManager = authenticationManager;
        this.jwtService = jwtService;
        this.refreshDays = refreshDays;
    }

    public record TokenPair(
            UUID userId,
            String email,
            String accessToken,
            String refreshToken,
            long expiresIn
    ) {}

    @Transactional
    public TokenPair register(
            String fullName,
            String email,
            String password
    ) {
        UUID userId = UUID.randomUUID();

        String normalizedEmail = email.trim().toLowerCase();

        Integer existing = jdbc.query(
                "SELECT 1 FROM users WHERE LOWER(email) = LOWER(?) LIMIT 1",
                rs -> rs.next() ? 1 : null,
                normalizedEmail
        );
        if (existing != null) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "An account with this email already exists"
            );
        }

        jdbc.update(
                """
                INSERT INTO users
                    (user_id, full_name, email, password_hash)
                VALUES (?, ?, ?, ?)
                """,
                userId,
                fullName.trim(),
                normalizedEmail,
                passwordEncoder.encode(password)
        );

        return issueTokens(userId, normalizedEmail);
    }

    public TokenPair login(String email, String password) {

        String normalizedEmail = email.trim().toLowerCase();

        try {
            authenticationManager.authenticate(
                    new UsernamePasswordAuthenticationToken(
                            normalizedEmail,
                            password
                    )
            );

        } catch (AuthenticationException ex) {

            throw new ResponseStatusException(
                    HttpStatus.UNAUTHORIZED,
                    "Invalid email or password"
            );
        }

        UUID userId = jdbc.queryForObject(
                "SELECT user_id FROM users WHERE LOWER(email) = LOWER(?)",
                UUID.class,
                normalizedEmail
        );

        return issueTokens(userId, normalizedEmail);
    }

    @Transactional
    public TokenPair refresh(String rawToken) {

        if (rawToken == null || rawToken.isBlank()) {
            throw unauthorized();
        }

        String hash = hashToken(rawToken);

        UUID userId = jdbc.query(
                """
                SELECT user_id
                FROM refresh_tokens
                WHERE token_hash = ?
                  AND revoked = FALSE
                  AND expires_at > CURRENT_TIMESTAMP
                """,
                rs -> rs.next()
                        ? rs.getObject("user_id", UUID.class)
                        : null,
                hash
        );

        if (userId == null) {
            throw unauthorized();
        }

        int updated = jdbc.update(
                """
                UPDATE refresh_tokens
                SET revoked = TRUE
                WHERE token_hash = ?
                  AND revoked = FALSE
                """,
                hash
        );

        if (updated != 1) {
            throw unauthorized();
        }

        String email = jdbc.queryForObject(
                """
                SELECT email
                FROM users
                WHERE user_id = ?
                  AND enabled = TRUE
                """,
                String.class,
                userId
        );

        return issueTokens(userId, email);
    }

    @Transactional
    public void logout(String rawToken) {

        if (rawToken == null || rawToken.isBlank()) {
            return;
        }

        jdbc.update(
                """
                UPDATE refresh_tokens
                SET revoked = TRUE
                WHERE token_hash = ?
                """,
                hashToken(rawToken)
        );
    }

    private TokenPair issueTokens(UUID userId, String email) {

        String accessToken =
                jwtService.generateAccessToken(userId, email);

        byte[] randomBytes = new byte[64];

        secureRandom.nextBytes(randomBytes);

        String refreshToken = Base64.getUrlEncoder()
                .withoutPadding()
                .encodeToString(randomBytes);

        Instant expiresAt = Instant.now()
                .plusSeconds(refreshDays * 86400);

        jdbc.update(
                """
                INSERT INTO refresh_tokens
                    (refresh_token_id, user_id, token_hash, expires_at)
                VALUES (?, ?, ?, ?)
                """,
                UUID.randomUUID(),
                userId,
                hashToken(refreshToken),
                java.sql.Timestamp.from(expiresAt)
        );

        return new TokenPair(
                userId,
                email,
                accessToken,
                refreshToken,
                900
        );
    }

    private String hashToken(String token) {

        try {
            byte[] digest = MessageDigest.getInstance("SHA-256")
                    .digest(token.getBytes(StandardCharsets.UTF_8));

            return HexFormat.of().formatHex(digest);

        } catch (Exception ex) {

            throw new IllegalStateException(
                    "Could not hash refresh token",
                    ex
            );
        }
    }

    private ResponseStatusException unauthorized() {

        return new ResponseStatusException(
                HttpStatus.UNAUTHORIZED,
                "Refresh token is invalid or expired"
        );
    }
}