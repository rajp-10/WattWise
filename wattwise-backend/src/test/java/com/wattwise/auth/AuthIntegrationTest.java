package com.wattwise.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.transaction.annotation.Transactional;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class AuthIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private JdbcTemplate jdbc;

    private final ObjectMapper objectMapper = new ObjectMapper();

    @Test
    void registerSuccessCreatesHashedUserWithNoAdminMembershipAndAllowsMeAndLogin() throws Exception {
        String email = "NewUser." + UUID.randomUUID() + "@Example.com";
        String password = "WattWiseSecure123!";
        String payload = objectMapper.writeValueAsString(Map.of(
                "fullName", "  New WattWise User  ",
                "email", email,
                "password", password
        ));

        MvcResult registerResult = mockMvc.perform(post("/api/v1/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(payload))
                .andExpect(status().isOk())
                .andExpect(header().exists(HttpHeaders.SET_COOKIE))
                .andExpect(jsonPath("$.userId").isNotEmpty())
                .andExpect(jsonPath("$.email").value(email.toLowerCase()))
                .andExpect(jsonPath("$.accessToken").isNotEmpty())
                .andExpect(jsonPath("$.tokenType").value("Bearer"))
                .andReturn();

        JsonNode registerJson = objectMapper.readTree(registerResult.getResponse().getContentAsString());
        String accessToken = registerJson.get("accessToken").asText();
        UUID userId = UUID.fromString(registerJson.get("userId").asText());

        // Password must be stored hashed, never plain text
        String storedHash = jdbc.queryForObject(
                "SELECT password_hash FROM users WHERE user_id = ?",
                String.class,
                userId
        );
        assertThat(storedHash).isNotNull();
        assertThat(storedHash).isNotEqualTo(password);
        assertThat(storedHash).startsWith("$2");

        // Public registration must never grant ADMIN or any organization membership
        Integer membershipCount = jdbc.queryForObject(
                "SELECT COUNT(*) FROM memberships WHERE user_id = ?",
                Integer.class,
                userId
        );
        assertThat(membershipCount).isZero();

        // Access token works on /api/v1/users/me and returns fullName + email
        mockMvc.perform(get("/api/v1/users/me")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + accessToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.userId").value(userId.toString()))
                .andExpect(jsonPath("$.fullName").value("New WattWise User"))
                .andExpect(jsonPath("$.email").value(email.toLowerCase()));

        // Login succeeds with registered credentials
        String loginPayload = objectMapper.writeValueAsString(Map.of(
                "email", email.toLowerCase(),
                "password", password
        ));
        mockMvc.perform(post("/api/v1/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(loginPayload))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.userId").value(userId.toString()))
                .andExpect(jsonPath("$.accessToken").isNotEmpty());
    }

    @Test
    void registerDuplicateEmailReturnsConflictCaseInsensitively() throws Exception {
        String email = "dup." + UUID.randomUUID() + "@wattwise.test";
        String firstPayload = objectMapper.writeValueAsString(Map.of(
                "fullName", "First User",
                "email", email.toLowerCase(),
                "password", "WattWiseSecure123!"
        ));

        mockMvc.perform(post("/api/v1/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(firstPayload))
                .andExpect(status().isOk());

        String duplicatePayload = objectMapper.writeValueAsString(Map.of(
                "fullName", "Second User",
                "email", email.toUpperCase(),
                "password", "WattWiseSecure123!"
        ));

        mockMvc.perform(post("/api/v1/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(duplicatePayload))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.message").value("An account with this email already exists"));
    }

    @Test
    void registerInvalidPayloadReturnsBadRequestWithFieldErrors() throws Exception {
        String invalidPayload = objectMapper.writeValueAsString(Map.of(
                "fullName", "",
                "email", "not-an-email",
                "password", "short"
        ));

        mockMvc.perform(post("/api/v1/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(invalidPayload))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"))
                .andExpect(jsonPath("$.fieldErrors.fullName").isNotEmpty())
                .andExpect(jsonPath("$.fieldErrors.email").isNotEmpty())
                .andExpect(jsonPath("$.fieldErrors.password").isNotEmpty());
    }

    @Test
    void loginWithWrongPasswordReturnsUnauthorized() throws Exception {
        String email = "wrongpw." + UUID.randomUUID() + "@wattwise.test";
        String registerPayload = objectMapper.writeValueAsString(Map.of(
                "fullName", "Valid User",
                "email", email,
                "password", "WattWiseSecure123!"
        ));
        mockMvc.perform(post("/api/v1/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(registerPayload))
                .andExpect(status().isOk());

        String badLoginPayload = objectMapper.writeValueAsString(Map.of(
                "email", email,
                "password", "WrongPassword123!"
        ));
        mockMvc.perform(post("/api/v1/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(badLoginPayload))
                .andExpect(status().isUnauthorized());
    }
}
