package com.wattwise.analytics;

import java.time.Instant;
import java.util.List;

import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.wattwise.analytics.dto.BuildingEnergySummary;
import com.wattwise.analytics.dto.DailyEnergyPoint;
import com.wattwise.analytics.dto.EnergyReadingResponse;
import com.wattwise.analytics.dto.HourlyEnergyPoint;
import com.wattwise.analytics.dto.ZoneComparisonItem;
import com.wattwise.analytics.dto.ZoneEnergySummary;
import com.wattwise.common.response.PageResponse;

@RestController
@RequestMapping("/api/v1")
public class AnalyticsController {

    private final AnalyticsService service;

    public AnalyticsController(AnalyticsService service) {
        this.service = service;
    }

    @GetMapping("/buildings/{buildingId}/analytics/summary")
    public BuildingEnergySummary getBuildingSummary(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable String buildingId,
            @RequestParam(required = false) Instant from,
            @RequestParam(required = false) Instant to
    ) {
        return service.getBuildingSummary(jwt.getSubject(), buildingId, from, to);
    }

    @GetMapping("/zones/{zoneId}/analytics/summary")
    public ZoneEnergySummary getZoneSummary(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable String zoneId,
            @RequestParam(required = false) Instant from,
            @RequestParam(required = false) Instant to
    ) {
        return service.getZoneSummary(jwt.getSubject(), zoneId, from, to);
    }

    @GetMapping("/buildings/{buildingId}/analytics/daily")
    public List<DailyEnergyPoint> getDailyConsumption(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable String buildingId,
            @RequestParam(required = false) String zoneId,
            @RequestParam(required = false) Instant from,
            @RequestParam(required = false) Instant to
    ) {
        return service.getDailyConsumption(jwt.getSubject(), buildingId, zoneId, from, to);
    }

    @GetMapping("/buildings/{buildingId}/analytics/hourly")
    public List<HourlyEnergyPoint> getHourlyTimeSeries(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable String buildingId,
            @RequestParam(required = false) String zoneId,
            @RequestParam(required = false) Instant from,
            @RequestParam(required = false) Instant to
    ) {
        return service.getHourlyTimeSeries(jwt.getSubject(), buildingId, zoneId, from, to);
    }

    @GetMapping("/buildings/{buildingId}/analytics/zone-comparison")
    public List<ZoneComparisonItem> getZoneComparison(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable String buildingId,
            @RequestParam(required = false) Instant from,
            @RequestParam(required = false) Instant to
    ) {
        return service.getZoneComparison(jwt.getSubject(), buildingId, from, to);
    }

    @GetMapping("/buildings/{buildingId}/analytics/readings")
    public PageResponse<EnergyReadingResponse> getHistoricalReadings(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable String buildingId,
            @RequestParam(required = false) String zoneId,
            @RequestParam(required = false) Instant from,
            @RequestParam(required = false) Instant to,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size
    ) {
        return service.getHistoricalReadings(jwt.getSubject(), buildingId, zoneId, from, to, page, size);
    }
}
