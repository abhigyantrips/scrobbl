import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { HugeiconsIcon } from "@hugeicons/react";
import { Moon02Icon, Sun03Icon } from "@hugeicons/core-free-icons";
import { useState, type FormEvent } from "react";
import { loginAdmin } from "@/lib/api";
import { useTheme } from "@/lib/theme";
import { ScrobblLogo } from "@/components/scrobbl-logo";
import { Button } from "@/components/ui/button";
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
    <main className="relative min-h-screen flex items-center justify-center px-4">
      <div className="absolute top-4 right-4">
        <Button
          variant="ghost"
          size="icon"
          onClick={toggleTheme}
          aria-label="Toggle theme"
        >
          <HugeiconsIcon
            icon={theme === "dark" ? Sun03Icon : Moon02Icon}
            size={16}
          />
        </Button>
      </div>

      <form
        onSubmit={handleSubmit}
        className="w-full max-w-sm rounded-xl border bg-card p-6 shadow-xs space-y-4"
      >
        <div className="space-y-1.5">
          <h1 className="text-foreground">
            <ScrobblLogo className="h-10 w-auto" />
            <span className="sr-only">Scrobbl.</span>
          </h1>
          <p className="text-sm text-muted-foreground">
            Sign in with your admin password to continue.
          </p>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="password" className="text-sm font-medium">
            Password
          </label>
          <Input
            id="password"
            type="password"
            autoComplete="current-password"
            required
            autoFocus
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>

        {error ? (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}

        <Button
          type="submit"
          disabled={login.isPending}
          className="w-full"
        >
          {login.isPending ? "Signing in…" : "Sign in"}
        </Button>
      </form>
    </main>
  );
}

export const Route = createFileRoute("/login")({
  component: LoginPage,
});
