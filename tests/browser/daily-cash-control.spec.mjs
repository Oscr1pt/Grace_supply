import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { spawn } from "node:child_process";

const enabled = process.env.DAILY_CASH_DISPOSABLE_TESTS === "1";
const url = process.env.LOCAL_SUPABASE_URL;
const anonKey = process.env.LOCAL_SUPABASE_ANON_KEY;
const serviceKey = process.env.LOCAL_SUPABASE_SERVICE_ROLE_KEY;
const container = process.env.LOCAL_SUPABASE_CONTAINER;
const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
const identity = {
  username: `daily-cash-${suffix}`,
  email: `daily-cash-${suffix}@example.test`,
  password: `DailyCash-${crypto.randomUUID()}-8!`,
};
let service;
let authUserId;
let priorCashFlag;
let sessionId;

function startLockedCashMovement(sql, marker) {
  const process = spawn(
    "docker",
    ["exec", "-i", container, "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1"],
    {
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    },
  );
  let output = "";
  let errorOutput = "";
  let resolveLocked;
  let rejectLocked;
  const locked = new Promise((resolve, reject) => {
    resolveLocked = resolve;
    rejectLocked = reject;
  });
  process.stdout.on("data", (chunk) => {
    output += chunk.toString();
    if (output.includes(marker)) resolveLocked();
  });
  process.stderr.on("data", (chunk) => {
    errorOutput += chunk.toString();
  });
  process.once("error", (error) =>
    rejectLocked(
      new Error(`Could not start isolated PostgreSQL concurrency check: ${error.message}`),
    ),
  );
  process.once("close", (code) => {
    if (code !== 0)
      rejectLocked(
        new Error(
          `Isolated PostgreSQL concurrency check failed (${code}): ${errorOutput.slice(-600)}`,
        ),
      );
    else if (!output.includes(marker))
      rejectLocked(
        new Error(
          "Isolated PostgreSQL concurrency check ended before acquiring the cash session lock.",
        ),
      );
  });
  process.stdin.end(sql);
  const finished = new Promise((resolve, reject) =>
    process.once("close", (code) =>
      code === 0
        ? resolve()
        : reject(
            new Error(
              `PostgreSQL concurrency transaction failed (${code}): ${errorOutput.slice(-600)}`,
            ),
          ),
    ),
  );
  return { locked, finished };
}

test.describe.serial("daily shared cash control", () => {
  test.skip(!enabled, "Cash UI integration requires the disposable local Grace Supabase stack.");

  test.beforeAll(async () => {
    if (!url || !anonKey || !serviceKey || !container)
      throw new Error("Daily cash needs explicit local Supabase metadata.");
    const target = new URL(url);
    if (!["127.0.0.1", "localhost", "[::1]"].includes(target.hostname))
      throw new Error("Daily cash refuses non-loopback Supabase URLs.");
    if (container !== "supabase_db_graceposallocbec162c")
      throw new Error("Daily cash refuses a database outside its dedicated local QA stack.");

    service = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const setting = await service
      .from("settings")
      .select("cash_control_enabled")
      .eq("id", "00000000-0000-0000-0000-000000000001")
      .single();
    if (setting.error)
      throw new Error(`Could not read local cash flag (${setting.error.code ?? "unknown"}).`);
    priorCashFlag = setting.data.cash_control_enabled;
    const open = await service.from("cash_sessions").select("id").eq("status", "open").limit(1);
    if (open.error)
      throw new Error(`Could not inspect local cash sessions (${open.error.code ?? "unknown"}).`);
    if (open.data.length)
      throw new Error("An existing local cash session is open; refusing to alter it.");

    const created = await service.auth.admin.createUser({
      email: identity.email,
      password: identity.password,
      email_confirm: true,
    });
    if (created.error)
      throw new Error(
        `Could not create synthetic local Auth user (${created.error.status ?? "unknown"}).`,
      );
    authUserId = created.data.user.id;
    const profile = await service.from("user_profiles").insert({
      auth_user_id: authUserId,
      username: identity.username,
      name: "Operador sintético de caja",
      role: "employee",
      permissions: ["sales", "cash"],
      active: true,
    });
    if (profile.error)
      throw new Error(
        `Could not create synthetic cash profile (${profile.error.code ?? "unknown"}).`,
      );
    const enabledFlag = await service
      .from("settings")
      .update({ cash_control_enabled: true })
      .eq("id", "00000000-0000-0000-0000-000000000001");
    if (enabledFlag.error)
      throw new Error(
        `Could not enable cash control in local QA (${enabledFlag.error.code ?? "unknown"}).`,
      );
  });

  test.afterAll(async () => {
    if (!service) return;
    if (authUserId) {
      const sessions = await service
        .from("cash_sessions")
        .select("id,opened_operation_id")
        .eq("opened_by", authUserId);
      if (sessions.error)
        throw new Error(
          `Could not collect exact synthetic cash session IDs (${sessions.error.code ?? "unknown"}).`,
        );
      const ids = sessions.data.map((row) => row.id);
      for (const id of ids) {
        const movements = await service
          .from("cash_movements")
          .select("operation_id")
          .eq("session_id", id);
        const closures = await service
          .from("cash_session_closures")
          .select("operation_id")
          .eq("session_id", id);
        if (movements.error || closures.error)
          throw new Error("Could not collect synthetic cash operation IDs for cleanup.");
        const operationIds = [
          sessions.data.find((row) => row.id === id).opened_operation_id,
          ...movements.data.map((row) => row.operation_id),
          ...closures.data.map((row) => row.operation_id),
        ];
        for (const table of [
          "cash_session_method_counts",
          "cash_session_closures",
          "cash_movements",
          "cash_sessions",
        ]) {
          const result = await service
            .from(table)
            .delete()
            .eq(
              table === "cash_session_method_counts" || table === "cash_session_closures"
                ? "session_id"
                : table === "cash_movements"
                  ? "session_id"
                  : "id",
              id,
            );
          if (result.error)
            throw new Error(
              `Synthetic cash cleanup failed for ${table} (${result.error.code ?? "unknown"}).`,
            );
        }
        if (operationIds.length) {
          const audit = await service
            .from("financial_audit_events")
            .delete()
            .in("operation_id", operationIds);
          if (audit.error)
            throw new Error(`Synthetic audit cleanup failed (${audit.error.code ?? "unknown"}).`);
          const operations = await service
            .from("business_operations")
            .delete()
            .in("id", operationIds);
          if (operations.error)
            throw new Error(
              `Synthetic operation cleanup failed (${operations.error.code ?? "unknown"}).`,
            );
        }
      }
      if (priorCashFlag !== undefined) {
        const restore = await service
          .from("settings")
          .update({ cash_control_enabled: priorCashFlag })
          .eq("id", "00000000-0000-0000-0000-000000000001");
        if (restore.error)
          throw new Error(
            `Could not restore local cash flag (${restore.error.code ?? "unknown"}).`,
          );
      }
      const profile = await service.from("user_profiles").delete().eq("auth_user_id", authUserId);
      if (profile.error)
        throw new Error(`Synthetic profile cleanup failed (${profile.error.code ?? "unknown"}).`);
      const deleted = await service.auth.admin.deleteUser(authUserId);
      if (deleted.error)
        throw new Error(`Synthetic Auth cleanup failed (${deleted.error.status ?? "unknown"}).`);
    }
  });

  test("opens, records movement, closes, and reads the same persisted session", async ({
    page,
  }) => {
    const actor = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const signed = await actor.auth.signInWithPassword({
      email: identity.email,
      password: identity.password,
    });
    if (signed.error || !signed.data.session) throw new Error("Synthetic GoTrue sign-in failed.");
    await page.addInitScript(
      ({ key, session }) => window.sessionStorage.setItem(key, JSON.stringify(session)),
      {
        key: actor.storageKey,
        session: signed.data.session,
      },
    );
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto("/sales");
    const disabled = await service
      .from("settings")
      .update({ cash_control_enabled: false })
      .eq("id", "00000000-0000-0000-0000-000000000001");
    expect(disabled.error).toBeNull();
    await page.reload();
    await expect(page.getByRole("button", { name: "Abrir caja" })).toHaveCount(0);
    const enabledFlag = await service
      .from("settings")
      .update({ cash_control_enabled: true })
      .eq("id", "00000000-0000-0000-0000-000000000001");
    expect(enabledFlag.error).toBeNull();
    const confirmedFlag = await service
      .from("settings")
      .select("cash_control_enabled")
      .eq("id", "00000000-0000-0000-0000-000000000001")
      .single();
    expect(confirmedFlag.data?.cash_control_enabled).toBe(true);
    await page.reload();
    await expect(page.getByRole("button", { name: "Abrir caja" })).toBeVisible({ timeout: 15_000 });

    await page.getByRole("button", { name: "Abrir caja" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.evaluate((element) =>
      Promise.all(
        element
          .getAnimations({ subtree: true })
          .map((animation) => animation.finished.catch(() => undefined)),
      ),
    );
    for (const viewport of [
      { width: 1280, height: 720 },
      { width: 1366, height: 768 },
      { width: 1440, height: 900 },
      { width: 1920, height: 1080 },
    ]) {
      await page.setViewportSize(viewport);
      const box = await dialog.boundingBox();
      expect(box).not.toBeNull();
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
      const overflow = await dialog.evaluate(
        (element) => element.scrollWidth > element.clientWidth,
      );
      expect(overflow).toBe(false);
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth > window.innerWidth ||
            document.documentElement.scrollHeight > window.innerHeight,
        ),
      ).toBe(false);
    }
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.getByLabel("Fondo inicial en efectivo").fill("100.00");
    await page.getByRole("button", { name: "Abrir jornada" }).click();
    await expect(page.getByRole("button", { name: "Cuadrar caja" })).toBeVisible();
    const openedSession = await service
      .from("cash_sessions")
      .select("id")
      .eq("opened_by", authUserId)
      .eq("status", "open")
      .single();
    expect(openedSession.error).toBeNull();
    const directWrite = await actor.from("cash_movements").insert({
      session_id: openedSession.data.id,
      direction: "entrada",
      method: "efectivo",
      amount: "1.00",
      concept: "Intento REST denegado",
      actor_id: authUserId,
      operation_id: crypto.randomUUID(),
    });
    expect(directWrite.error).not.toBeNull();
    expect(["42501", "401", "403"]).toContain(
      String(directWrite.error.code ?? directWrite.error.status),
    );
    const directRows = await service
      .from("cash_movements")
      .select("id", { count: "exact", head: true })
      .eq("session_id", openedSession.data.id);
    expect(directRows.error).toBeNull();
    expect(directRows.count).toBe(0);
    await page.getByRole("button", { name: "Movimiento" }).click();
    await page.getByRole("combobox").nth(1).click();
    await page.getByRole("option", { name: "Tarjeta" }).click();
    await page.getByLabel("Importe").fill("20.00");
    await page.getByLabel("Concepto").fill("Aporte sintético de prueba");
    await page.getByRole("button", { name: "Registrar entrada" }).click();
    await expect(page.getByRole("button", { name: "Cuadrar caja" })).toBeVisible();

    const tabs = page.getByRole("navigation", { name: "Vistas de ventas" });
    const historyTab = page.locator(".pos-cash-workspace");
    await tabs.getByRole("button", { name: "Cuadres" }).click();
    await expect(historyTab.getByRole("row", { name: /Abierta.*Pendiente/ })).toBeVisible();

    await page.getByRole("button", { name: "Cuadrar caja" }).click();
    await expect(page.getByText("Calculando importes esperados…")).toBeHidden();
    const cashInput = page.getByLabel("Importe verificado efectivo");
    await cashInput.fill("102.00");
    await page.getByLabel("Importe verificado tarjeta").fill("20.00");
    await page.getByLabel("Importe verificado transferencia").fill("0.00");
    await page.getByLabel("Importe verificado otro").fill("0.00");
    await page.getByLabel("Importe verificado cheque").fill("0.00");
    await page
      .getByLabel("Motivo obligatorio de la diferencia")
      .fill("Verificacion de concurrencia sintetica");
    await expect(page.getByRole("button", { name: "Confirmar cierre" })).toBeEnabled();
    await cashInput.press("ControlOrMeta+a");
    await cashInput.press("Backspace");
    await expect(cashInput).toHaveValue("");
    await expect(page.getByRole("button", { name: "Confirmar cierre" })).toBeDisabled();
    await cashInput.fill("102.00");
    const concurrentMovementKey = crypto.randomUUID();
    const concurrency = startLockedCashMovement(
      [
        "BEGIN;",
        `SELECT set_config('request.jwt.claim.sub', '${authUserId}', true);`,
        "SET LOCAL ROLE authenticated;",
        `SELECT public.post_cash_movement(jsonb_build_object('idempotency_key', '${concurrentMovementKey}', 'direction', 'entrada', 'method', 'efectivo', 'amount', '1.00', 'concept', 'Entrada concurrente sintetica'));`,
        "\\echo CASH_SESSION_LOCK_HELD",
        "SELECT pg_sleep(2.5);",
        "COMMIT;",
      ].join("\n"),
      "CASH_SESSION_LOCK_HELD",
    );
    await concurrency.locked;
    const closeStartedAt = Date.now();
    await page.getByRole("button", { name: "Confirmar cierre" }).click();
    await concurrency.finished;
    expect(Date.now() - closeStartedAt).toBeGreaterThanOrEqual(1500);
    await expect(page.getByText(/Jornada cerrada/)).toBeVisible();

    await expect(historyTab.getByRole("row", { name: /Cerrada.*Con diferencias/ })).toBeVisible();
    await page
      .locator(".pos-page-header")
      .getByRole("button", { name: "Cuadres", exact: true })
      .click();
    await expect(page.getByText("Historial de cuadres")).toBeVisible();
    await expect(page.getByText("Con diferencias")).toBeVisible();
    const historyDialog = page.getByRole("dialog");
    for (const viewport of [
      { width: 1280, height: 720 },
      { width: 1366, height: 768 },
      { width: 1440, height: 900 },
      { width: 1920, height: 1080 },
    ]) {
      await page.setViewportSize(viewport);
      const box = await historyDialog.boundingBox();
      expect(box).not.toBeNull();
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
      expect(
        await historyDialog.evaluate((element) => element.scrollWidth > element.clientWidth),
      ).toBe(false);
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth > window.innerWidth ||
            document.documentElement.scrollHeight > window.innerHeight,
        ),
      ).toBe(false);
    }
    await page.setViewportSize({ width: 1366, height: 768 });
    const filters = page.getByRole("dialog").getByRole("combobox");
    let releaseStaleHistory;
    let markStaleIntercepted;
    const staleIntercepted = new Promise((resolve) => {
      markStaleIntercepted = resolve;
    });
    let markCurrentHistoryDone;
    const currentHistoryDone = new Promise((resolve) => {
      markCurrentHistoryDone = resolve;
    });
    let markStaleHistoryDone;
    const staleHistoryDone = new Promise((resolve) => {
      markStaleHistoryDone = resolve;
    });
    let holdOneHistoryResponse = true;
    await page.route("**/rest/v1/rpc/list_cash_sessions", async (route) => {
      if (holdOneHistoryResponse) {
        holdOneHistoryResponse = false;
        markStaleIntercepted();
        await new Promise((resolve) => {
          releaseStaleHistory = resolve;
        });
        await route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ code: "XX000", message: "stale synthetic QA response" }),
        });
        markStaleHistoryDone();
      } else {
        const response = await route.fetch();
        await route.fulfill({ response });
        markCurrentHistoryDone();
      }
    });
    await filters.nth(0).click();
    await page.getByRole("option", { name: "Hoy" }).click();
    await staleIntercepted;
    await filters.nth(1).click();
    await page.getByRole("option", { name: "Operador sintético de caja" }).click();
    await currentHistoryDone;
    releaseStaleHistory();
    await staleHistoryDone;
    await expect(page.getByRole("alert")).toHaveCount(0);
    await page.unroute("**/rest/v1/rpc/list_cash_sessions");
    await filters.nth(2).click();
    await page.getByRole("option", { name: "Cerrada" }).click();
    await filters.nth(3).click();
    await page.getByRole("option", { name: "Sin diferencias" }).click();
    await expect(page.getByText("No hay jornadas para estos filtros.")).toBeVisible();
    await page.getByRole("button", { name: "Limpiar filtros" }).click();
    await expect(page.getByText("Con diferencias")).toBeVisible();
    await page.getByRole("button", { name: "Ver" }).click();
    await expect(page.getByRole("heading", { name: "Detalle de jornada" })).toBeVisible();
    await expect(page.getByText("Aporte sintético de prueba")).toBeVisible();

    const session = await service
      .from("cash_sessions")
      .select("id,status,opening_amount")
      .eq("opened_by", authUserId)
      .single();
    expect(session.error).toBeNull();
    sessionId = session.data.id;
    expect(session.data.status).toBe("closed");
    expect(Number(session.data.opening_amount)).toBe(100);
    const counts = await service
      .from("cash_session_method_counts")
      .select("method,expected_amount,verified_amount,difference")
      .eq("session_id", sessionId);
    expect(counts.error).toBeNull();
    expect(counts.data).toHaveLength(5);
    expect(counts.data.find((row) => row.method === "efectivo")).toMatchObject({
      expected_amount: 101,
      verified_amount: 102,
      difference: 1,
    });
    expect(counts.data.find((row) => row.method === "tarjeta")).toMatchObject({
      expected_amount: 20,
      verified_amount: 20,
      difference: 0,
    });
    const firstPage = await actor.rpc("list_cash_sessions", {
      p_status: "closed",
      p_result: "con_diferencias",
      p_page: 1,
      p_page_size: 1,
    });
    const secondPage = await actor.rpc("list_cash_sessions", {
      p_status: "closed",
      p_result: "con_diferencias",
      p_page: 2,
      p_page_size: 1,
    });
    expect(firstPage.error).toBeNull();
    expect(firstPage.data.total_count).toBe(1);
    expect(firstPage.data.items).toHaveLength(1);
    expect(secondPage.error).toBeNull();
    expect(secondPage.data.total_count).toBe(1);
    expect(secondPage.data.items).toHaveLength(0);
    const revoked = await service
      .from("user_profiles")
      .update({ active: false })
      .eq("auth_user_id", authUserId);
    expect(revoked.error).toBeNull();
    const staleSessionStatus = await actor.rpc("get_cash_control_status");
    expect(staleSessionStatus.error?.code).toBe("42501");
  });
});
