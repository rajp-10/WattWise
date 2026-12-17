import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  type ReactNode,
} from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/hooks/useAuth';
import {
  getOrganizations,
  getOrganizationMembers,
  getBuildings,
  getZones,
  type BuildingDto,
  type ZoneDto,
} from '@/services/api/client';
import type { Organization, OrganizationRole } from '@/types';

export interface ActiveScope {
  orgId: string | null;
  buildingId: string | null;
  buildingName: string | null;
  zoneId: string | null;
  userRole: OrganizationRole | null;
  zones: ZoneDto[];
}

let currentScope: ActiveScope = {
  orgId: null,
  buildingId: null,
  buildingName: null,
  zoneId: null,
  userRole: null,
  zones: [],
};

export function getActiveBuildingScope(): ActiveScope {
  return currentScope;
}

interface OrgContextValue {
  organizations: Organization[];
  buildings: BuildingDto[];
  zones: ZoneDto[];
  selectedOrgId: string | null;
  selectedBuildingId: string | null;
  selectedZoneId: string | null;
  userRole: OrganizationRole | null;
  isLoading: boolean;
  error: string | null;
  setSelectedOrgId: (orgId: string) => void;
  setSelectedBuildingId: (buildingId: string) => void;
  setSelectedZoneId: (zoneId: string | null) => void;
  refreshScope: () => Promise<void>;
}

const OrgContext = createContext<OrgContextValue | null>(null);

export function OrgProvider({ children }: { children: ReactNode }) {
  const { isAuthenticated, user } = useAuth();
  const queryClient = useQueryClient();

  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [buildings, setBuildings] = useState<BuildingDto[]>([]);
  const [zones, setZones] = useState<ZoneDto[]>([]);
  const [selectedOrgId, setSelectedOrgIdState] = useState<string | null>(null);
  const [selectedBuildingId, setSelectedBuildingIdState] = useState<string | null>(null);
  const [selectedZoneId, setSelectedZoneIdState] = useState<string | null>(null);
  const [userRole, setUserRole] = useState<OrganizationRole | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const syncModuleScope = useCallback(
    (
      orgId: string | null,
      buildingId: string | null,
      buildingName: string | null,
      zoneId: string | null,
      role: OrganizationRole | null,
      zoneList: ZoneDto[],
    ) => {
      currentScope = { orgId, buildingId, buildingName, zoneId, userRole: role, zones: zoneList };
    },
    [],
  );

  const loadOrganizations = useCallback(async () => {
    if (!isAuthenticated) {
      setOrganizations([]);
      setBuildings([]);
      setZones([]);
      setSelectedOrgIdState(null);
      setSelectedBuildingIdState(null);
      setSelectedZoneIdState(null);
      setUserRole(null);
      syncModuleScope(null, null, null, null, null, []);
      return;
    }

    setIsLoading(true);
    setError(null);
    const orgRes = await getOrganizations();
    if (orgRes.error) {
      setError(orgRes.error);
      setIsLoading(false);
      return;
    }
    const orgList = orgRes.data || [];
    setOrganizations(orgList);
    if (orgList.length > 0) {
      setSelectedOrgIdState((prev) =>
        prev && orgList.some((o) => o.orgId === prev) ? prev : orgList[0]!.orgId,
      );
    } else {
      setSelectedOrgIdState(null);
    }
    setIsLoading(false);
  }, [isAuthenticated, syncModuleScope]);

  useEffect(() => {
    void loadOrganizations();
  }, [loadOrganizations]);

  useEffect(() => {
    if (!isAuthenticated || !selectedOrgId) {
      setBuildings([]);
      setSelectedBuildingIdState(null);
      setUserRole(null);
      return;
    }

    let active = true;
    (async () => {
      const [membersRes, buildingsRes] = await Promise.all([
        getOrganizationMembers(selectedOrgId),
        getBuildings(selectedOrgId),
      ]);
      if (!active) return;

      const meMember = (membersRes.data || []).find(
        (m) => m.userId === user?.id || m.email.toLowerCase() === (user?.email || '').toLowerCase(),
      );
      const role = meMember?.role ?? null;
      setUserRole(role);

      const bList = buildingsRes.data || [];
      setBuildings(bList);
      const nextBld =
        selectedBuildingId && bList.some((b) => b.buildingId === selectedBuildingId)
          ? selectedBuildingId
          : bList[0]?.buildingId ?? null;
      setSelectedBuildingIdState(nextBld);
      if (!nextBld) {
        setZones([]);
        setSelectedZoneIdState(null);
        syncModuleScope(selectedOrgId, null, null, null, role, []);
      }
    })();

    return () => {
      active = false;
    };
  }, [isAuthenticated, selectedOrgId, user?.id, user?.email, syncModuleScope]);

  useEffect(() => {
    if (!isAuthenticated || !selectedBuildingId) {
      setZones([]);
      setSelectedZoneIdState(null);
      syncModuleScope(selectedOrgId, null, null, null, userRole, []);
      return;
    }

    let active = true;
    (async () => {
      const zonesRes = await getZones(selectedBuildingId);
      if (!active) return;
      const zList = zonesRes.data || [];
      setZones(zList);
      const selectedBldObj = buildings.find((b) => b.buildingId === selectedBuildingId);
      syncModuleScope(
        selectedOrgId,
        selectedBuildingId,
        selectedBldObj?.buildingName ?? null,
        selectedZoneId,
        userRole,
        zList,
      );
      void queryClient.invalidateQueries();
    })();

    return () => {
      active = false;
    };
  }, [isAuthenticated, selectedOrgId, selectedBuildingId, selectedZoneId, userRole, syncModuleScope, queryClient]);

  const setSelectedOrgId = useCallback((orgId: string) => {
    setSelectedOrgIdState(orgId);
    setSelectedBuildingIdState(null);
    setSelectedZoneIdState(null);
  }, []);

  const setSelectedBuildingId = useCallback((buildingId: string) => {
    setSelectedBuildingIdState(buildingId);
    setSelectedZoneIdState(null);
  }, []);

  const setSelectedZoneId = useCallback((zoneId: string | null) => {
    setSelectedZoneIdState(zoneId);
  }, []);

  return (
    <OrgContext.Provider
      value={{
        organizations,
        buildings,
        zones,
        selectedOrgId,
        selectedBuildingId,
        selectedZoneId,
        userRole,
        isLoading,
        error,
        setSelectedOrgId,
        setSelectedBuildingId,
        setSelectedZoneId,
        refreshScope: loadOrganizations,
      }}
    >
      {children}
    </OrgContext.Provider>
  );
}

const FALLBACK_CONTEXT: OrgContextValue = {
  organizations: [],
  buildings: [],
  zones: [],
  selectedOrgId: null,
  selectedBuildingId: null,
  selectedZoneId: null,
  userRole: null,
  isLoading: false,
  error: null,
  setSelectedOrgId: () => {},
  setSelectedBuildingId: () => {},
  setSelectedZoneId: () => {},
  refreshScope: async () => {},
};

export function useOrg(): OrgContextValue {
  const ctx = useContext(OrgContext);
  return ctx ?? FALLBACK_CONTEXT;
}
