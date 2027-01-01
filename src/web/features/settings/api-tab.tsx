import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import { Key01Icon } from "@hugeicons/core-free-icons";
import { useState, type FormEvent } from "react";
import type { ApiTokenSummary, TokenScope } from "../../../shared/types";
import { createToken, fetchTokens, revokeToken } from "@/lib/api";
import { formatRelativeTime } from "@/lib/format";
import { SelectField } from "@/components/select-field";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { CopyButton } from "./shared";

export function ApiTab({ origin }: { origin: string }) {
  const queryClient = useQueryClient();
  const tokensQuery = useQuery({
    queryKey: ["tokens"],
    queryFn: fetchTokens,
  });

  const [tokenLabel, setTokenLabel] = useState("");
  const [tokenScope, setTokenScope] = useState<TokenScope>("read");
  const [revealedToken, setRevealedToken] = useState<{
    label: string;
    scope: TokenScope;
    rawToken: string;
  } | null>(null);
  const [tokenToRevoke, setTokenToRevoke] = useState<ApiTokenSummary | null>(
    null,
  );

  const createTokenMutation = useMutation({
    mutationFn: () =>
      createToken({ label: tokenLabel.trim(), scope: tokenScope }),
    onSuccess: async (res) => {
      setTokenLabel("");
      setRevealedToken({
        label: res.token.label,
        scope: res.token.scope,
        rawToken: res.rawToken,
      });
      await queryClient.invalidateQueries({ queryKey: ["tokens"] });
      await queryClient.invalidateQueries({ queryKey: ["settings"] });
    },
  });

  const revokeTokenMutation = useMutation({
    mutationFn: (id: string) => revokeToken(id),
    onSuccess: async () => {
      setTokenToRevoke(null);
      await queryClient.invalidateQueries({ queryKey: ["tokens"] });
      await queryClient.invalidateQueries({ queryKey: ["settings"] });
    },
  });

  const handleCreateToken = (event: FormEvent) => {
    event.preventDefault();
    if (!tokenLabel.trim()) return;
    createTokenMutation.mutate();
  };

  const readSnippet = `curl -H "Authorization: Bearer <READ_TOKEN>" \\
  "${origin}/api/v1/overview?range=30d"`;
  const scrobbleEndpoint = `${origin}/apis/listenbrainz`;

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <div>
            <CardTitle>API &amp; Scrobble Tokens</CardTitle>
            <CardDescription>
              Scoped tokens for read APIs and ListenBrainz scrobblers
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent className="space-y-5">
          <form
            onSubmit={handleCreateToken}
            className="flex flex-wrap items-end gap-3"
          >
            <div className="flex-1 min-w-48 space-y-1.5">
              <label className="block text-sm text-muted-foreground">
                Label
              </label>
              <Input
                required
                value={tokenLabel}
                onChange={(e) => setTokenLabel(e.target.value)}
                placeholder="e.g. Personal website or Pano Scrobbler"
              />
            </div>
            <div className="w-full sm:w-64 space-y-1.5">
              <label className="block text-sm text-muted-foreground">
                Scope
              </label>
              <SelectField
                label="Token scope"
                value={tokenScope}
                onValueChange={(next) => setTokenScope(next as TokenScope)}
                options={[
                  { value: "read", label: "read (/api/v1/*)" },
                  {
                    value: "scrobble",
                    label: "scrobble (ListenBrainz & games)",
                  },
                ]}
              />
            </div>
            <Button
              type="submit"
              variant="default"
              disabled={!tokenLabel.trim() || createTokenMutation.isPending}
            >
              <HugeiconsIcon icon={Key01Icon} size={15} />
              Create Token
            </Button>
          </form>

          {revealedToken ? (
            <div className="rounded-[var(--radius)] border border-border bg-[var(--success)] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-medium text-[var(--success-foreground)]">
                  Token created for {revealedToken.label} ({revealedToken.scope}
                  ) — copy it now, it will not be shown again:
                </p>
                <CopyButton text={revealedToken.rawToken} />
              </div>
              <pre className="overflow-x-auto rounded-lg bg-card p-3 font-mono text-sm text-foreground select-all border border-border">
                {revealedToken.rawToken}
              </pre>
            </div>
          ) : null}

          {tokensQuery.data && tokensQuery.data.tokens.length > 0 ? (
            <ul className="divide-y divide-border rounded-[var(--radius)] border border-border overflow-hidden">
              {tokensQuery.data.tokens.map((tok) => (
                <li
                  key={tok.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm bg-background"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-foreground truncate">
                        {tok.label}
                      </span>
                      <Badge
                        variant={tok.scope === "read" ? "secondary" : "outline"}
                      >
                        {tok.scope}
                      </Badge>
                      {tok.revokedAt ? (
                        <Badge variant="destructive">Revoked</Badge>
                      ) : null}
                    </div>
                    <p className="text-xs text-muted-foreground font-mono tabular-nums">
                      {tok.tokenPrefix}… · Last used:{" "}
                      {formatRelativeTime(tok.lastUsedAt)}
                    </p>
                  </div>
                  {!tok.revokedAt ? (
                    <Button
                      size="sm"
                      variant="destructive"
                      disabled={revokeTokenMutation.isPending}
                      onClick={() => setTokenToRevoke(tok)}
                    >
                      Revoke
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">
              No tokens created yet.
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div>
            <CardTitle>Endpoints &amp; Setup</CardTitle>
            <CardDescription>
              Connect external scrobblers or pull read-only data into your own
              site
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="code-panel">
              <div className="code-panel-header">
                <span>Read API Snippet</span>
                <CopyButton text={readSnippet} />
              </div>
              <pre className="font-mono">
                <code>{readSnippet}</code>
              </pre>
              <div className="code-panel-note">
                Endpoints: <code>/api/v1/overview</code>,{" "}
                <code>/api/v1/diary</code>, <code>/api/v1/music</code>,{" "}
                <code>/api/v1/now-playing</code>,{" "}
                <code>/api/v1/feed.json</code>
              </div>
            </div>

            <div className="code-panel">
              <div className="code-panel-header">
                <span>ListenBrainz Scrobble Endpoint</span>
                <CopyButton text={scrobbleEndpoint} />
              </div>
              <pre className="font-mono">
                <code>{scrobbleEndpoint}</code>
              </pre>
              <div className="code-panel-note">
                Point Pano Scrobbler, Web Scrobbler, Navidrome, or{" "}
                <code>multi-scrobbler</code> to this base URL (or{" "}
                <code>{origin}</code>) with a <code>scrobble</code> token —
                clients append <code>/1/validate-token</code> and{" "}
                <code>/1/submit-listens</code> automatically.
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Revoke Token Confirmation */}
      <AlertDialog
        open={Boolean(tokenToRevoke)}
        onOpenChange={(open) => {
          if (!open && !revokeTokenMutation.isPending) setTokenToRevoke(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Revoke &ldquo;{tokenToRevoke?.label}&rdquo;?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Any scrobbler or client using token{" "}
              <code className="font-mono">{tokenToRevoke?.tokenPrefix}…</code>{" "}
              will immediately lose access. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={revokeTokenMutation.isPending}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={revokeTokenMutation.isPending}
              onClick={() => {
                if (tokenToRevoke) {
                  revokeTokenMutation.mutate(tokenToRevoke.id);
                }
              }}
            >
              {revokeTokenMutation.isPending ? "Revoking…" : "Revoke Token"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
