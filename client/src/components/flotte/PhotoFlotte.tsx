import { useQuery } from "@tanstack/react-query";
import { api } from "@/api/appsScript";
import { useAuth } from "@/lib/auth";

/** Photo conservée dans Drive, affichée via le serveur (le responsable n'a pas besoin d'accès au Drive). */
export function PhotoFlotte({ fileId, alt = "Photo", legende }: { fileId: string; alt?: string; legende?: string }) {
  const { user } = useAuth();
  const { data, isLoading } = useQuery({
    queryKey: ["flotte-fichier", fileId],
    queryFn: () => api.flotteSuivi.fichier(user!.email, fileId),
    enabled: !!user,
    staleTime: Infinity,
  });
  return (
    <div className="overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
      {data ? (
        <a href={data.dataUrl} target="_blank" rel="noreferrer"><img src={data.dataUrl} alt={alt} className="aspect-square w-full object-cover" /></a>
      ) : (
        <div className="flex aspect-square items-center justify-center text-xs text-slate-400">{isLoading ? "Chargement…" : "Indisponible"}</div>
      )}
      {legende && <div className="px-2 py-1 text-[11px] text-slate-500">{legende}</div>}
    </div>
  );
}
