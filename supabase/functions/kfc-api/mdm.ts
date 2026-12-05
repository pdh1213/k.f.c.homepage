type Reply = (body: unknown, status?: number) => Response;
const policyColumns = {
  disableCamera: "disable_camera",
  wifiLocked: "wifi_locked",
  bluetoothBlocked: "bluetooth_blocked",
  filesRestricted: "files_restricted",
  kioskEnabled: "kiosk_enabled",
} as const;
const extendedPolicies = Object.values(policyColumns).slice(1);
const deviceFields = [
  "id,label,model,sdk,owner,disable_camera,camera_applied,last_seen,expires_at,paired_at,revoked_at",
  "wifi_locked,bluetooth_blocked,files_restricted,kiosk_enabled,agent_version,telemetry,lock_requested_at,lock_applied_at",
].join(",");
const uuid = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";
const lockLifetime = 30 * 60 * 1000;
const randomToken = (size: number) => hex(crypto.getRandomValues(new Uint8Array(size)));
const hash = async (value: string) => hex(new Uint8Array(
  await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)),
));

function hex(bytes: Uint8Array) {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

function readTelemetry(input: unknown) {
  const value = input as Record<string, unknown> | null;
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const integer = (datum: unknown, minimum: number, maximum: number) =>
    typeof datum === "number" && Number.isInteger(datum) && datum >= minimum && datum <= maximum ? datum : null;
  const bool = (datum: unknown) => typeof datum === "boolean" ? datum : null;
  const charge = ["charging", "full", "plugged", "battery"];
  const health = ["good", "overheat", "dead", "overvoltage", "failure", "cold"];
  return {
    battery: integer(value.battery, 0, 100),
    temperature: integer(value.temperature, -400, 1200),
    charge: typeof value.charge === "string" && charge.includes(value.charge) ? value.charge : null,
    health: typeof value.health === "string" && health.includes(value.health) ? value.health : null,
    wifiOn: bool(value.wifiOn),
    bluetoothOn: bool(value.bluetoothOn),
    secureScreen: bool(value.secureScreen),
    lockPermission: bool(value.lockPermission),
    kioskReady: bool(value.kioskReady),
    kioskApplied: bool(value.kioskApplied),
    maintenance: bool(value.maintenance),
    wifiApplied: bool(value.wifiApplied),
    bluetoothApplied: bool(value.bluetoothApplied),
    filesApplied: bool(value.filesApplied),
    session: bool(value.session),
  };
}

export async function mdmRoute(
  db: any, path: string, method: string, input: Record<string, unknown>,
  requireAdmin: () => { id: number }, reply: Reply,
) {
  const now = new Date().toISOString();
  const table = () => db.from("mdm_devices");
  const read = async (query: PromiseLike<any>) => {
    const result = await query;
    if (result.error) throw result.error;
    return result.data;
  };
  const error = (message: string, status: number, code?: string) =>
    reply({ message, ...(code ? { code } : {}) }, status);

  if (method === "POST" && path === "mdm/enroll") {
    const { code, model, sdk, owner } = input;
    if (typeof code !== "string" || !/^[0-9a-f]{32}$/.test(code)
        || typeof model !== "string" || model.length < 1 || model.length > 100
        || typeof sdk !== "number" || !Number.isInteger(sdk) || sdk < 34 || sdk > 100
        || typeof owner !== "boolean") return error("등록 정보를 확인해 주세요.", 400);
    const token = randomToken(32);
    const row = await read(table().update({
      model, sdk, owner, token_hash: await hash(token),
      paired_at: now, last_seen: now, code_hash: null,
    }).eq("code_hash", await hash(code)).is("paired_at", null).is("revoked_at", null)
      .gt("expires_at", now).select("id").maybeSingle());
    return row ? reply({ token }, 201) : error("등록 코드를 사용할 수 없습니다.", 404);
  }
  if (method === "POST" && path === "mdm/sync") {
    const { token, owner, cameraApplied, agentVersion, lockAck } = input;
    if (typeof token !== "string" || !/^[0-9a-f]{64}$/.test(token)
        || typeof owner !== "boolean" || typeof cameraApplied !== "boolean") {
      return error("기기 인증 정보를 확인해 주세요.", 400);
    }
    const tokenHash = await hash(token);
    const modern = typeof agentVersion === "number" && Number.isInteger(agentVersion) && agentVersion >= 2 && agentVersion <= 1000;
    const telemetry = modern ? readTelemetry(input.telemetry) : null;
    if (modern && !telemetry) return error("기기 상태 형식을 확인해 주세요.", 400);
    const row = await read(table().update({
      last_seen: now, owner, camera_applied: owner && cameraApplied,
      agent_version: modern ? agentVersion : null, telemetry,
    }).eq("token_hash", tokenHash).is("revoked_at", null)
      .select("disable_camera,wifi_locked,bluetooth_blocked,files_restricted,kiosk_enabled,lock_request,lock_requested_at,lock_applied_at")
      .maybeSingle());
    if (row) {
      const policy = { disableCamera: row.disable_camera };
      if (!modern) return reply(policy);
      let command = owner && row.lock_request && !row.lock_applied_at
        && Date.now() - Date.parse(row.lock_requested_at) < lockLifetime ? row.lock_request : null;
      if (command && command === lockAck) {
        await read(table().update({ lock_applied_at: now }).eq("token_hash", tokenHash)
          .is("revoked_at", null).eq("lock_request", command).is("lock_applied_at", null));
        command = null;
      }
      return reply({ ...policy, wifiLocked: row.wifi_locked, bluetoothBlocked: row.bluetooth_blocked,
        filesRestricted: row.files_restricted, kioskEnabled: row.kiosk_enabled, lockCommand: command });
    }
    const revoked = await read(table().select("revoked_at").eq("token_hash", tokenHash).maybeSingle());
    return revoked?.revoked_at
      ? error("이 기기의 연결이 해제되었습니다.", 403, "DEVICE_REVOKED")
      : error("기기 인증 정보를 확인해 주세요.", 401);
  }
  if (!path.startsWith("admin/mdm")) return error("요청한 기능을 찾을 수 없습니다.", 404);
  const admin = requireAdmin();
  if (method === "GET" && path === "admin/mdm") {
    const devices = await read(table().select(deviceFields)
      .or("paired_at.not.is.null,expires_at.gt." + now).is("revoked_at", null)
      .order("created_at", { ascending: false }).limit(200));
    return reply({ devices });
  }
  if (method === "POST" && path === "admin/mdm/codes") {
    const label = typeof input.label === "string" ? input.label.trim() : "";
    if (!label || label.length > 60) return error("기기 이름을 1~60자로 입력해 주세요.", 400);
    const code = randomToken(16);
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    if ("kioskEnabled" in input && typeof input.kioskEnabled !== "boolean") return error("키오스크 설정을 확인해 주세요.", 400);
    const pending = await read(table().insert({ label, code_hash: await hash(code), expires_at: expiresAt,
      created_by: admin.id, kiosk_enabled: input.kioskEnabled === true }).select("id").maybeSingle());
    return reply({ code, expiresAt, id: pending?.id }, 201);
  }
  const lock = new RegExp("^admin/mdm/(" + uuid + ")/lock$").exec(path);
  if (lock && method === "POST") {
    const device = await read(table().update({ lock_request: crypto.randomUUID(), lock_requested_at: now, lock_applied_at: null })
      .eq("id", lock[1]).eq("owner", true).gte("agent_version", 2).eq("telemetry->>secureScreen", "true")
      .eq("telemetry->>lockPermission", "true")
      .is("revoked_at", null).not("paired_at", "is", null).select(deviceFields).maybeSingle());
    return device ? reply({ device }) : error("기기의 화면 잠금 암호와 원격 잠금 권한을 확인해 주세요.", 409);
  }
  const match = new RegExp("^admin/mdm/(" + uuid + ")$").exec(path);
  if (match && method === "PATCH") {
    const entries = Object.entries(input);
    if (!entries.length || entries.some(([key, value]) => !Object.hasOwn(policyColumns, key) || typeof value !== "boolean")) {
      return error("정책 설정을 확인해 주세요.", 400);
    }
    const change = Object.fromEntries(entries.map(([key, value]) => [policyColumns[key as keyof typeof policyColumns], value]));
    const query = table().update(change).eq("id", match[1]).eq("owner", true).is("revoked_at", null).not("paired_at", "is", null);
    if (extendedPolicies.some(column => Object.hasOwn(change, column))) query.gte("agent_version", 2);
    const device = await read(query.select(deviceFields).maybeSingle());
    return device ? reply({ device }) : error("등록된 기기를 찾지 못했습니다.", 404);
  }
  if (match && method === "DELETE") {
    const row = await read(table().update({ revoked_at: now, code_hash: null })
      .eq("id", match[1]).is("revoked_at", null).select("id").maybeSingle());
    return row ? reply({ message: "연결을 해제했습니다." }) : error("기기를 찾지 못했습니다.", 404);
  }
  return error("요청한 기능을 찾을 수 없습니다.", 404);
}
