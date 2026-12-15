package com.wattwise.user;

import java.util.UUID;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/users")
public class userController {

    private final JdbcTemplate jdbc;

    public userController(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public record UserProfile(
            String userId,
            String fullName,
            String email
    ) {}

    @GetMapping("/me")
    public UserProfile me(@AuthenticationPrincipal Jwt jwt) {
        UUID userId = UUID.fromString(jwt.getSubject());

        return jdbc.queryForObject(
                """
                SELECT user_id, full_name, email
                FROM users
                WHERE user_id = ? AND enabled = TRUE
                """,
                (rs, rowNum) -> new UserProfile(
                        rs.getString("user_id"),
                        rs.getString("full_name"),
                        rs.getString("email")
                ),
                userId
        );
    }
}