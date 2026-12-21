import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ArrowUpRight01Icon,
  Moon02Icon,
  Sun03Icon,
} from "@hugeicons/core-free-icons";
import { useState, type FormEvent } from "react";
import { loginAdmin } from "@/lib/api";
import { useTheme } from "@/lib/theme";
import { ScrobblLogo } from "@/components/scrobbl-logo";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

function LoginPage() {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { theme, toggleTheme } = useTheme();

  const login = useMutation({
    mutationFn: (candidate: string) => loginAdmin(candidate),
    onSuccess: async () => {
      setError(null);
      await queryClient.invalidateQueries({ queryKey: ["auth", "me"] });
      void navigate({ to: "/", replace: true });
    },
    onError: (err) => {
      setError(err instanceof Error ? err.message : "Sign in failed");
    },
  });

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    login.mutate(password);
  };

  return (
    <main className="login-page">
      <Card className="login-card gap-6 [--card-spacing:28px]">
        <div className="flex items-center justify-between gap-4">
          <div className="text-foreground">
            <ScrobblLogo className="h-10 w-auto" />
            <span className="sr-only">Scrobbl.</span>
          </div>
          <Button
            variant="outline"
            size="icon"
            className="theme-toggle"
            onClick={toggleTheme}
            aria-label={
              theme === "dark" ? "Switch to light mode" : "Switch to dark mode"
            }
            title={
              theme === "dark" ? "Switch to light mode" : "Switch to dark mode"
            }
          >
            <HugeiconsIcon
              icon={theme === "dark" ? Sun03Icon : Moon02Icon}
              size={18}
            />
          </Button>
        </div>

        <p className="text-sm text-muted-foreground leading-relaxed">
          Sign in with your admin password to continue.
        </p>

        <form onSubmit={handleSubmit} className="space-y-5">
          <label className="flex flex-col gap-2 text-sm text-muted-foreground">
            Password
            <Input
              id="password"
              type="password"
              autoComplete="current-password"
              required
              autoFocus
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>

          {error ? (
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
          ) : null}

          <Button
            type="submit"
            variant="default"
            disabled={login.isPending}
            className="w-full justify-between px-4"
          >
            <span>{login.isPending ? "Signing in…" : "Continue"}</span>
            <HugeiconsIcon icon={ArrowUpRight01Icon} size={16} />
          </Button>
        </form>
      </Card>
    </main>
  );
}

export const Route = createFileRoute("/login")({
  component: LoginPage,
});
