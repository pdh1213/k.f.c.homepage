type Reply = (body: unknown, status?: number) => Response;
const deviceFields = "id,label,model,sdk,owner,disable_camera,camera_applied,last_seen,expires_at,paired_at,revoked_at";
const randomToken = (size: number) => hex(crypto.getRandomValues(new Uint8Array(size)));
const hash = async (value: string) => hex(new Uint8Array(
  await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)),
));

function hex(bytes: Uint8Array) {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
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
    const { token, owner, cameraApplied } = input;
    if (typeof token !== "string" || !/^[0-9a-f]{64}$/.test(token)
        || typeof owner !== "boolean" || typeof cameraApplied !== "boolean") {
      return error("기기 인증 정보를 확인해 주세요.", 400);
    }
    const tokenHash = await hash(token);
    const row = await read(table().update({
      last_seen: now, owner, camera_applied: owner && cameraApplied,
    }).eq("token_hash", tokenHash).is("revoked_at", null).select("disable_camera").maybeSingle());
    if (row) return reply({ disableCamera: row.disable_camera });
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
    await read(table().insert({ label, code_hash: await hash(code), expires_at: expiresAt, created_by: admin.id }));
    return reply({ code, expiresAt }, 201);
  }
  const match = /^admin\/mdm\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/.exec(path);
  if (match && method === "PATCH") {
    if (typeof input.disableCamera !== "boolean") return error("정책 설정을 확인해 주세요.", 400);
    const device = await read(table().update({ disable_camera: input.disableCamera })
      .eq("id", match[1]).is("revoked_at", null).not("paired_at", "is", null)
      .select(deviceFields).maybeSingle());
    return device ? reply({ device }) : error("등록된 기기를 찾지 못했습니다.", 404);
  }
  if (match && method === "DELETE") {
    const row = await read(table().update({ revoked_at: now, code_hash: null })
      .eq("id", match[1]).is("revoked_at", null).select("id").maybeSingle());
    return row ? reply({ message: "연결을 해제했습니다." }) : error("기기를 찾지 못했습니다.", 404);
  }
  return error("요청한 기능을 찾을 수 없습니다.", 404);
}
