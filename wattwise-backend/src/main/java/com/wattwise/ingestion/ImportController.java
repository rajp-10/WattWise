package com.wattwise.ingestion;

import org.springframework.http.MediaType;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import com.wattwise.ingestion.dto.CsvImportSummary;

@RestController
@RequestMapping("/api/v1/organizations/{orgId}/imports")
public class ImportController {

    private final MetadataImportService metadataImportService;
    private final EnergyReadingImportService energyReadingImportService;
    private final InterventionImportService interventionImportService;

    public ImportController(
            MetadataImportService metadataImportService,
            EnergyReadingImportService energyReadingImportService,
            InterventionImportService interventionImportService
    ) {
        this.metadataImportService = metadataImportService;
        this.energyReadingImportService = energyReadingImportService;
        this.interventionImportService = interventionImportService;
    }

    @PostMapping(
            value = "/zones-metadata",
            consumes = MediaType.MULTIPART_FORM_DATA_VALUE
    )
    public CsvImportSummary importZonesMetadata(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable String orgId,
            @RequestParam("file") MultipartFile file
    ) {
        return metadataImportService.importZonesMetadata(jwt.getSubject(), orgId, file);
    }

    @PostMapping(
            value = "/energy-readings",
            consumes = MediaType.MULTIPART_FORM_DATA_VALUE
    )
    public CsvImportSummary importEnergyReadings(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable String orgId,
            @RequestParam("file") MultipartFile file
    ) {
        return energyReadingImportService.importEnergyReadings(jwt.getSubject(), orgId, file);
    }

    @PostMapping(
            value = "/interventions",
            consumes = MediaType.MULTIPART_FORM_DATA_VALUE
    )
    public CsvImportSummary importInterventions(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable String orgId,
            @RequestParam("file") MultipartFile file
    ) {
        return interventionImportService.importInterventions(jwt.getSubject(), orgId, file);
    }
}
