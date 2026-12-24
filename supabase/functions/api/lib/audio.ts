// Musica para Reels: busca na biblioteca do Instagram com a conta do proprio cliente (Audio API da Meta).
// Usado pelo painel do time e pelo portal do cliente. Conta simulada (demonstracao) recebe faixas de exemplo.
import { db, HttpError, str } from "./core.ts";
import { AudioTrack, IgError, searchAudio } from "./instagram.ts";

// Faixas de exemplo da conta simulada: percorrem o fluxo inteiro sem chamar a Meta. Os IDs nao existem no Instagram.
const DEMO_TRACKS: AudioTrack[] = [
  ["900000000000001", "Manhã de Sol", "Trilha de exemplo", 152_000],
  ["900000000000002", "Passo Leve", "Trilha de exemplo", 118_000],
  ["900000000000003", "Café na Varanda", "Trilha de exemplo", 134_000],
  ["900000000000004", "Rua de Sábado", "Trilha de exemplo", 97_000],
  ["900000000000005", "Fim de Tarde", "Trilha de exemplo", 171_000],
].map(([id, title, artist, ms]) => ({ id: id as string, title: title as string, artist: artist as string, duration_ms: ms as number, cover: null, preview: null, type: "music" as const, username: null }));

const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export async function audioSearch(clientId: string, query: unknown, type: unknown): Promise<{ tracks: AudioTrack[]; trending: boolean; simulated: boolean; note: string }> {
  const q = str(query, 80);
  const kind = type === "original_sound" ? "original_sound" : "music";
  const note = "Só aparecem as faixas que a Meta libera para aplicativos. A lista pode ser menor que a do Instagram.";
  const { data: acc } = await db.from("social_accounts").select("id, external_id, status, simulated").eq("client_id", clientId).eq("platform", "instagram").maybeSingle();
  if (!acc || acc.status !== "connected") throw new HttpError(409, "ig_not_connected", "Conecte o Instagram para buscar músicas.");
  if (acc.simulated) {
    const tracks = q ? DEMO_TRACKS.filter((t) => fold(`${t.title} ${t.artist}`).includes(fold(q))) : DEMO_TRACKS;
    return { tracks, trending: !q, simulated: true, note: "Conta simulada: faixas de exemplo, só para demonstração." };
  }
  const { data: token } = await db.rpc("ig_token_read", { p_account_id: acc.id });
  if (!token) throw new HttpError(409, "ig_not_connected", "Reconecte o Instagram para buscar músicas.");
  try {
    return { tracks: await searchAudio(acc.external_id, token as string, q, kind), trending: !q, simulated: false, note };
  } catch (e) {
    if (e instanceof IgError) {
      if (e.tokenInvalid) throw new HttpError(409, "ig_not_connected", "A conexão com o Instagram caiu. Reconecte para buscar músicas.");
      throw new HttpError(502, "audio_unavailable", `O Instagram não devolveu a lista de músicas: ${e.message}`);
    }
    throw e;
  }
}
