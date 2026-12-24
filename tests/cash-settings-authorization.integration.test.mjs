import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
import test from "node:test";

const enabled = process.env.RUN_LOCAL_CASH_SETTINGS_INTEGRATION === "1";
const url = process.env.LOCAL_SUPABASE_URL;
const anonKey = process.env.LOCAL_SUPABASE_ANON_KEY;
const serviceKey = process.env.LOCAL_SUPABASE_SERVICE_ROLE_KEY;
const container = process.env.LOCAL_SUPABASE_CONTAINER;
const settingsId = "00000000-0000-0000-0000-000000000001";
const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
const identities = [
  {
    role: "admin",
    username: `cash-settings-admin-${suffix}`,
    email: `cash-settings-admin-${suffix}@example.test`,
    name: "Synthetic cash settings admin",
    permissions: [],
  },
  {
    role: "employee",
    username: `cash-settings-employee-${suffix}`,
    email: `cash-settings-employee-${suffix}@example.test`,
    name: "Synthetic cash settings employee",
    permissions: ["sales"],
  },
].map((identity) => ({ ...identity, password: `CashSettings-${crypto.randomUUID()}-9!` }));

test(
  "local Auth/PostgREST permits active-admin cash flag update and denies employee/anon",
  { skip: !enabled },
  async () => {
    const approvedPorts = new Map([
      ["supabase_db_graceposallocbec162c", "56121"],
      ["supabase_db_chg35gracerelease714089e", "57431"],
    ]);
    assert.ok(
      approvedPorts.has(container),
      "an approved disposable Grace Supply stack is required",
    );
    const endpoint = new URL(url);
    assert.equal(endpoint.protocol, "http:");
    assert.ok(["localhost", "127.0.0.1"].includes(endpoint.hostname));
    assert.equal(endpoint.port, approvedPorts.get(container));
    assert.ok(anonKey && serviceKey);

    const service = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const created = [];
    let priorFlag;
    try {
      const setting = await service
        .from("settings")
        .select("cash_control_enabled")
        .eq("id", settingsId)
        .single();
      assert.ifError(setting.error);
      priorFlag = setting.data.cash_control_enabled;
      assert.equal(priorFlag, false);
      const open = await service.from("cash_sessions").select("id").eq("status", "open").limit(1);
      assert.ifError(open.error);
      assert.equal(open.data.length, 0);

      for (const identity of identities) {
        const auth = await service.auth.admin.createUser({
          email: identity.email,
          password: identity.password,
          email_confirm: true,
        });
        assert.ifError(auth.error);
        created.push(auth.data.user.id);
        const profile = await service.from("user_profiles").insert({
          auth_user_id: auth.data.user.id,
          username: identity.username,
          name: identity.name,
          role: identity.role,
          permissions: identity.permissions,
          active: true,
        });
        assert.ifError(profile.error);
      }

      const actor = async (identity) => {
        const client = createClient(url, anonKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        });
        const login = await client.auth.signInWithPassword({
          email: identity.email,
          password: identity.password,
        });
        assert.ifError(login.error);
        assert.ok(login.data.session);
        return client;
      };

      const admin = await actor(identities[0]);
      const enabled = await admin
        .from("settings")
        .update({ cash_control_enabled: true })
        .eq("id", settingsId)
        .select("cash_control_enabled");
      assert.ifError(enabled.error);
      assert.deepEqual(enabled.data, [{ cash_control_enabled: true }]);

      const employee = await actor(identities[1]);
      const denied = await employee
        .from("settings")
        .update({ cash_control_enabled: false })
        .eq("id", settingsId)
        .select("cash_control_enabled");
      assert.ifError(denied.error);
      assert.deepEqual(denied.data, []);

      const anonymous = createClient(url, anonKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const anonymousUpdate = await anonymous
        .from("settings")
        .update({ cash_control_enabled: false })
        .eq("id", settingsId)
        .select("cash_control_enabled");
      assert.ok(anonymousUpdate.error);

      const afterDeniedAttempts = await service
        .from("settings")
        .select("cash_control_enabled")
        .eq("id", settingsId)
        .single();
      assert.ifError(afterDeniedAttempts.error);
      assert.equal(afterDeniedAttempts.data.cash_control_enabled, true);

      const disabled = await admin
        .from("settings")
        .update({ cash_control_enabled: false })
        .eq("id", settingsId)
        .select("cash_control_enabled");
      assert.ifError(disabled.error);
      assert.deepEqual(disabled.data, [{ cash_control_enabled: false }]);
    } finally {
      const open = await service.from("cash_sessions").select("id").eq("status", "open").limit(1);
      if (open.error) throw new Error("Could not verify local cash-session cleanup.");
      if (open.data.length)
        throw new Error("Refusing to restore the flag while a cash session is open.");
      if (priorFlag !== undefined) {
        const restore = await service
          .from("settings")
          .update({ cash_control_enabled: priorFlag })
          .eq("id", settingsId);
        if (restore.error) throw new Error("Could not restore the prior local QA cash flag.");
      }
      for (const userId of created.reverse()) {
        const profile = await service.from("user_profiles").delete().eq("auth_user_id", userId);
        if (profile.error) throw new Error("Could not remove a synthetic local QA profile.");
        const user = await service.auth.admin.deleteUser(userId);
        if (user.error) throw new Error("Could not remove a synthetic local Auth user.");
      }
    }
  },
);
