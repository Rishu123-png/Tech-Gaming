import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type pg from "pg";
import { freshDatabase, inRollback, publishTestLegalVersions } from "./harness";

/** Migration C (20261218100900): revoke client EXECUTE on guard_legal_document_versions(). */

const FN = "public.guard_legal_document_versions()";

async function privileges(c: pg.Client) {
  const r = await c.query<Record<string, boolean>>(
    `select has_function_privilege('anon', $1, 'EXECUTE') as anon,
            has_function_privilege('authenticated', $1, 'EXECUTE') as authenticated,
            has_function_privilege('service_role', $1, 'EXECUTE') as service_role,
            (proacl is null or exists (select 1 from aclexplode(proacl) a where a.grantee = 0 and a.privilege_type = 'EXECUTE')) as public
       from pg_proc where oid = $1::regprocedure`,
    [FN],
  );
  return r.rows[0];
}

describe("Migration C: baseline vs post-migration EXECUTE", () => {
  let pre: pg.Client;
  let post: pg.Client;
  before(async () => {
    pre = await freshDatabase({ database: "tech_gamer_c_pre", stopBefore: "20261218100900" });
    post = await freshDatabase({ database: "tech_gamer_c_post" });
  });
  after(async () => {
    await pre?.end();
    await post?.end();
  });

  it("baseline (pre-C): PUBLIC, anon, authenticated and service_role all hold EXECUTE", async () => {
    assert.deepEqual(await privileges(pre), { anon: true, authenticated: true, service_role: true, public: true });
  });

  it("post-C: no client role and no PUBLIC holds EXECUTE", async () => {
    assert.deepEqual(await privileges(post), { anon: false, authenticated: false, service_role: false, public: false });
  });

  it("post-C: a direct RPC call is refused for the client roles (defence in depth)", async () => {
    for (const role of ["anon", "authenticated"]) {
      await assert.rejects(
        inRollback(post, async (q) => {
          await q(`set local role ${role}`);
          await q(`select ${FN}`);
        }),
        /permission denied/,
        role,
      );
    }
  });

  it("post-C: trigger row is unchanged and enabled ('O')", async () => {
    const r = await post.query<{ tgenabled: string; fn: string }>(
      `select t.tgenabled, p.oid::regprocedure::text as fn from pg_trigger t
         join pg_proc p on p.oid = t.tgfoid
        where t.tgname = 'legal_document_versions_guard' and not t.tgisinternal`,
    );
    assert.equal(r.rows.length, 1);
    assert.equal(r.rows[0].tgenabled, "O");
    assert.equal(r.rows[0].fn, "guard_legal_document_versions()");
  });
});

describe("Migration C: the trigger still fires after EXECUTE is revoked", () => {
  let c: pg.Client;
  let publishedId: string;
  before(async () => {
    c = await freshDatabase({ database: "tech_gamer_c_fire" });
    await publishTestLegalVersions((s, p) => c.query(s, p));
    publishedId = (await c.query<{ id: string }>("select id from public.legal_document_versions where status = 'published' limit 1")).rows[0].id;
  });
  after(async () => c?.end());

  for (const role of ["postgres", "service_role"]) {
    it(`${role}: UPDATE of a published version is blocked by the trigger`, async () => {
      await assert.rejects(
        inRollback(c, async (q) => {
          if (role !== "postgres") await q(`set local role ${role}`);
          await q("update public.legal_document_versions set title = 'changed' where id = $1", [publishedId]);
        }),
        /PUBLISHED_LEGAL_VERSION_IMMUTABLE/,
      );
    });

    it(`${role}: DELETE of a published version is blocked by the trigger`, async () => {
      await assert.rejects(
        inRollback(c, async (q) => {
          if (role !== "postgres") await q(`set local role ${role}`);
          await q("delete from public.legal_document_versions where id = $1", [publishedId]);
        }),
        /PUBLISHED_LEGAL_VERSION_IMMUTABLE/,
      );
    });
  }

  it("postgres: updating a DRAFT version still succeeds (the guard passes through, not blocks)", async () => {
    await inRollback(c, async (q) => {
      const ins = await q(
        `insert into public.legal_document_versions (document_type, version, title, status)
         values ('terms', 'draft-c-test', 'Draft C', 'draft') returning id`,
      );
      const id = ins.rows[0].id;
      const upd = await q("update public.legal_document_versions set title = 'Draft C2' where id = $1 returning title", [id]);
      assert.equal(upd.rows[0].title, "Draft C2");
    });
  });

  it("anon/authenticated cannot reach the table directly (no UPDATE/DELETE grant), so the guard is the only layer they could meet", async () => {
    for (const role of ["anon", "authenticated"]) {
      await assert.rejects(
        inRollback(c, async (q) => {
          await q(`set local role ${role}`);
          await q("update public.legal_document_versions set title = 'x' where id = $1", [publishedId]);
        }),
        /permission denied/,
        role,
      );
    }
  });
});
