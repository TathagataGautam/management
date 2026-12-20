import React, { createContext, useContext, useState, useCallback, useEffect } from "react";
import { sb } from "./supabase";
import { getCached, setCached, invalidateCache } from "./cache";
import type { Profile, Batch, Student, Teacher, StaffMember, Session } from "./types";
import { ACADEMY_INFO } from "./utils";
import { isAdminRole, normalizeRole } from "./attendanceGuard";

interface AppState {
  profile: Profile | null;
  batches: Batch[];
  students: Student[];
  teachers: Teacher[];
  staff: StaffMember[];
  sessions: Session[];
  myBatchIds: string[];
  myRights: string[];
  settings: Record<string, string>;
  logoSrc: string;
  loadingCore: boolean;
  coreError: string | null;
  refreshCore: (force?: boolean) => Promise<void>;
  isAdmin: boolean;
  isPrincipal: boolean;
  isManager: boolean; // admin or principal
  // Kul sangrah / fees ka kul yog sirf Admin ko dikhega — Principal
  // fees jod sakta hai, par kul yog nahi dekh sakta.
  canCollectTotal: boolean;
  // Manager ko sab batch; teacher/staff ko sirf tick kiye hue batch.
  canAccessBatch: (batchId?: string | null) => boolean;
  hasRight: (right: "library_manage" | "library_attendance" | "admission") => boolean;
}

const AppCtx = createContext<AppState>({
  profile: null,
  batches: [],
  students: [],
  teachers: [],
  staff: [],
  sessions: [],
  myBatchIds: [],
  myRights: [],
  settings: {},
  logoSrc: ACADEMY_INFO.defaultLogo,
  loadingCore: true,
  coreError: null,
  refreshCore: async () => {},
  isAdmin: false,
  isPrincipal: false,
  isManager: false,
  canCollectTotal: false,
  canAccessBatch: () => false,
  hasRight: () => false,
});

export const AppDataProvider: React.FC<{
  profile: Profile;
  children: React.ReactNode;
}> = ({ profile, children }) => {
  const cachedCore = getCached<{
    batches: Batch[];
    students: Student[];
    teachers: Teacher[];
    staff: StaffMember[];
    sessions: Session[];
    myBatchIds: string[];
    myRights: string[];
    settings: Record<string, string>;
  }>(`core:${profile.id}`, 10 * 60_000);

  const [batches, setBatches] = useState<Batch[]>(cachedCore?.batches || []);
  const [students, setStudents] = useState<Student[]>(cachedCore?.students || []);
  const [teachers, setTeachers] = useState<Teacher[]>(cachedCore?.teachers || []);
  const [staff, setStaff] = useState<StaffMember[]>(cachedCore?.staff || []);
  const [sessions, setSessions] = useState<Session[]>(cachedCore?.sessions || []);
  const [myBatchIds, setMyBatchIds] = useState<string[]>(cachedCore?.myBatchIds || []);
  const [myRights, setMyRights] = useState<string[]>(cachedCore?.myRights || []);
  const [settings, setSettings] = useState<Record<string, string>>(cachedCore?.settings || {});
  const [loadingCore, setLoadingCore] = useState(!cachedCore);
  const [coreError, setCoreError] = useState<string | null>(null);

  const isAdmin = isAdminRole(profile.role);
  const isPrincipal = normalizeRole(profile.role) === "principal";
  const isManager = isAdmin || isPrincipal;
  const canCollectTotal = isAdmin;

  const canAccessBatch = useCallback(
    (batchId?: string | null) => {
      if (isManager) return true;
      if (!batchId) return false;
      return myBatchIds.includes(batchId);
    },
    [isManager, myBatchIds]
  );

  const hasRight = useCallback(
    (right: "library_manage" | "library_attendance" | "admission") => {
      if (isManager) return true;
      return myRights.includes(right);
    },
    [isManager, myRights]
  );

  const refreshCore = useCallback(
    async (force = false) => {
      if (force) invalidateCache(`core:${profile.id}`);
      if (!cachedCore && !force) setLoadingCore(true);
      setCoreError(null);
      try {
        const [
          batchRes,
          studentRes,
          teacherRes,
          staffRes,
          sessionRes,
          pbRes,
          prRes,
          setRes,
        ] = await Promise.all([
          sb.from("batches").select("*").is("deleted_at", null).order("name"),
          sb
            .from("students")
            .select(
              "id,name,parent_name,father_name,mother_name,mobile,father_mobile,mother_mobile,class_name,batch_id,admission_no,admission_date,fee_amount,discount,address,dob,gender,category,religion,left_reason,left_date,photo_url,family_id,active,created_at"
            )
            .is("deleted_at", null)
            .order("name"),
          sb.from("teachers").select("*").is("deleted_at", null).order("name"),
          sb.from("staff").select("*").is("deleted_at", null).order("name"),
          sb.from("sessions").select("*").is("deleted_at", null).order("start_date", { ascending: false }),
          sb.from("profile_batches").select("batch_id").eq("profile_id", profile.id),
          sb.from("profile_rights").select("right_name").eq("profile_id", profile.id),
          sb.from("app_settings").select("key,value"),
        ]);

        const loadError =
          batchRes.error ||
          studentRes.error ||
          teacherRes.error ||
          staffRes.error ||
          sessionRes.error ||
          pbRes.error ||
          prRes.error ||
          setRes.error;
        if (loadError) {
          // Galti par purana (cache wala) data vaise hi rakho —
          // khali suchi se asal data na mite.
          setCoreError(loadError.message);
          return;
        }

        const nextBatches = (batchRes.data as Batch[]) || [];
        const nextStudents = (studentRes.data as Student[]) || [];
        const nextTeachers = (teacherRes.data as Teacher[]) || [];
        const nextStaff = (staffRes.data as StaffMember[]) || [];
        const nextSessions = (sessionRes.data as Session[]) || [];
        const nextBatchIds = ((pbRes.data || []) as Array<{ batch_id: string }>).map(
          (x) => x.batch_id
        );
        const nextRights = ((prRes.data || []) as Array<{ right_name: string }>).map(
          (x) => x.right_name
        );
        const nextSettings: Record<string, string> = {};
        for (const row of (setRes.data || []) as Array<{ key: string; value: string }>) {
          nextSettings[row.key] = row.value;
        }

        setBatches(nextBatches);
        setStudents(nextStudents);
        setTeachers(nextTeachers);
        setStaff(nextStaff);
        setSessions(nextSessions);
        setMyBatchIds(nextBatchIds);
        setMyRights(nextRights);
        setSettings(nextSettings);

        setCached(`core:${profile.id}`, {
          batches: nextBatches,
          students: nextStudents,
          teachers: nextTeachers,
          staff: nextStaff,
          sessions: nextSessions,
          myBatchIds: nextBatchIds,
          myRights: nextRights,
          settings: nextSettings,
        });
      } catch (err) {
        setCoreError(
          err instanceof Error ? err.message : "Could not load academy data"
        );
      } finally {
        setLoadingCore(false);
      }
    },
    [profile.id]
  );

  useEffect(() => {
    refreshCore(false);
  }, [refreshCore]);

  const logoSrc = settings.academy_logo_url || settings.logo_data_url || ACADEMY_INFO.defaultLogo;

  return (
    <AppCtx.Provider
      value={{
        profile,
        batches,
        students,
        teachers,
        staff,
        sessions,
        myBatchIds,
        myRights,
        settings,
        logoSrc,
        loadingCore,
        coreError,
        refreshCore,
        isAdmin,
        isPrincipal,
        isManager,
        canCollectTotal,
        canAccessBatch,
        hasRight,
      }}
    >
      {children}
    </AppCtx.Provider>
  );
};

export const useAppData = () => useContext(AppCtx);
