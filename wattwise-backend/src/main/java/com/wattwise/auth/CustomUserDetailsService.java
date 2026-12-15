package com.wattwise.auth;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.userdetails.User;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.stereotype.Service;

@Service
public class CustomUserDetailsService implements UserDetailsService {

    private final JdbcTemplate jdbcTemplate;

    public CustomUserDetailsService(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    @Override
    public UserDetails loadUserByUsername(String email) {
        return jdbcTemplate.query(
                """
                SELECT email, password_hash, enabled
                FROM users
                WHERE LOWER(email) = LOWER(?)
                """,
                rs -> {
                    if (!rs.next()) {
                        throw new UsernameNotFoundException("User not found");
                    }

                    return User.withUsername(rs.getString("email"))
                            .password(rs.getString("password_hash"))
                            .disabled(!rs.getBoolean("enabled"))
                            .authorities("ROLE_USER")
                            .build();
                },
                email
        );
    }
}