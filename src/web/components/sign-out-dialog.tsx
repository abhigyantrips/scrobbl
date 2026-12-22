import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { logoutAdmin } from "@/lib/api";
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

export function SignOutConfirmDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const logout = useMutation({
    mutationFn: logoutAdmin,
    onSuccess: async () => {
      onOpenChange(false);
      queryClient.clear();
      await queryClient.invalidateQueries({ queryKey: ["auth", "me"] });
      void navigate({ to: "/login", replace: true });
    },
  });

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Sign out of scrobbl?</AlertDialogTitle>
          <AlertDialogDescription>
            You&apos;ll need your admin password to sign back in on this
            browser.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {logout.isError ? (
          <p className="text-sm text-destructive" role="alert">
            {logout.error instanceof Error
              ? logout.error.message
              : "Failed to sign out."}
          </p>
        ) : null}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={logout.isPending}>
            Cancel
          </AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={logout.isPending}
            onClick={() => logout.mutate()}
          >
            {logout.isPending ? "Signing out…" : "Sign out"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
