export type Provider = "gemini" | "groq" | "tavily";

export type Slot = {
  slot: number;
  label: string;
  key: string;
};

const ENV_NAME: Record<Provider, string> = {
  gemini: "GEMINI_KEYS",
  groq: "GROQ_KEYS",
  tavily: "TAVILY_KEYS",
};

/**
 * Formato: GEMINI_KEYS=AIza...|pessoal,AIza...|trabalho
 * Separador é `|` porque `#` em .env inicia comentário e corta o resto da linha.
 * Sem rótulo, vira "chave-N". A chave nunca sai daqui para o banco ou para o log.
 */
export function readKeys(provider: Provider): Slot[] {
  const raw = process.env[ENV_NAME[provider]] ?? "";
  return raw
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry, i) => {
      const [key, label] = entry.split("|").map((part) => part.trim());
      return { slot: i + 1, label: label || `chave-${i + 1}`, key };
    });
}

export function envName(provider: Provider) {
  return ENV_NAME[provider];
}
