import { sql } from "drizzle-orm";
import { db } from "./db";
import { apiKeys } from "./schema";
import { envName, readKeys, type Provider, type Slot } from "./env";

type Row = { slot: number };

function rows<T>(result: unknown): T[] {
  return result as T[];
}

/**
 * Aluga uma chave saudável por análise: LRU entre as que não estão em cooldown.
 * O cooldown vive no Postgres, não na memória — sobrevive a cold start e a
 * múltiplas instâncias serverless.
 */
export async function lease(provider: Provider): Promise<Slot> {
  const slots = readKeys(provider);
  if (!slots.length) {
    throw new Error(`Nenhuma chave de ${provider}. Configure ${envName(provider)} no .env.`);
  }
  const d = db();

  await d
    .insert(apiKeys)
    .values(slots.map((s) => ({ provider, slot: s.slot, label: s.label })))
    .onConflictDoUpdate({
      target: [apiKeys.provider, apiKeys.slot],
      set: { label: sql`excluded.label` },
    });

  // UPDATE ... ORDER BY não existe no Postgres: a escolha LRU vai na subquery.
  const picked = rows<Row>(
    await d.execute(sql`
      update api_keys set last_used_at = now(), calls = calls + 1
      where provider = ${provider}
        and slot = (
          select slot from api_keys
          where provider = ${provider}
            and (cooldown_until is null or cooldown_until < now())
          order by last_used_at nulls first
          limit 1
          for update skip locked
        )
      returning slot
    `),
  );

  let slot = picked[0]?.slot;
  if (!slot) {
    const fallback = rows<Row>(
      await d.execute(sql`
        select slot from api_keys
        where provider = ${provider}
        order by cooldown_until nulls last
        limit 1
      `),
    );
    slot = fallback[0]?.slot;
  }
  const found = slots.find((s) => s.slot === slot);
  if (!found) throw new Error(`Slot ${slot} de ${provider} não existe no .env.`);
  return found;
}

export async function markFailure(provider: Provider, slot: number, cooldownSeconds = 60) {
  await db().execute(sql`
    update api_keys
    set failures = failures + 1,
        cooldown_until = now() + make_interval(secs => ${cooldownSeconds})
    where provider = ${provider} and slot = ${slot}
  `);
}

export async function keyHealth() {
  return db().select().from(apiKeys).orderBy(apiKeys.provider, apiKeys.slot);
}
