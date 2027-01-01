import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import type { ProfileSettings } from "../../../shared/types";
import { updateSettings } from "@/lib/api";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/components/ui/combobox";
import { Input, Textarea } from "@/components/ui/input";

const FALLBACK_TIMEZONES = [
  "UTC",
  "Asia/Kolkata",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "Europe/London",
  "Europe/Berlin",
  "Europe/Paris",
  "Asia/Tokyo",
  "Asia/Singapore",
  "Australia/Sydney",
];

function getSupportedTimezones(): string[] {
  try {
    if (
      typeof Intl !== "undefined" &&
      typeof Intl.supportedValuesOf === "function"
    ) {
      const supported = Intl.supportedValuesOf("timeZone");
      if (supported.length > 0) {
        return supported.includes("UTC") ? supported : ["UTC", ...supported];
      }
    }
  } catch {
    // fall back to curated list
  }
  return FALLBACK_TIMEZONES;
}

function getBrowserTimezone(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
  } catch {
    return null;
  }
}

export function GeneralTab({ profile }: { profile?: ProfileSettings }) {
  const queryClient = useQueryClient();
  const [displayName, setDisplayName] = useState("");
  const [username, setUsername] = useState("");
  const [bio, setBio] = useState("");
  const [timezone, setTimezone] = useState(
    () => getBrowserTimezone() ?? "UTC",
  );
  const [profileMessage, setProfileMessage] = useState<string | null>(null);

  const browserTimezone = useMemo(() => getBrowserTimezone(), []);
  const timezoneOptions = useMemo(() => {
    const base = getSupportedTimezones();
    const extra = new Set<string>();
    if (timezone && !base.includes(timezone)) extra.add(timezone);
    if (browserTimezone && !base.includes(browserTimezone)) {
      extra.add(browserTimezone);
    }
    return extra.size > 0 ? [...extra, ...base] : base;
  }, [timezone, browserTimezone]);

  useEffect(() => {
    if (!profile) return;
    setDisplayName(profile.displayName);
    setUsername(profile.username);
    setBio(profile.bio);
    setTimezone(profile.timezone);
  }, [profile]);

  const saveProfile = useMutation({
    mutationFn: () =>
      updateSettings({
        displayName: displayName.trim(),
        username: username.trim(),
        bio: bio.trim(),
        timezone: timezone.trim(),
      }),
    onSuccess: async () => {
      setProfileMessage("Profile saved.");
      await queryClient.invalidateQueries({ queryKey: ["settings"] });
      await queryClient.invalidateQueries({ queryKey: ["overview"] });
    },
    onError: (err) => {
      setProfileMessage(
        err instanceof Error ? err.message : "Failed to save profile",
      );
    },
  });

  const handleSaveProfile = (event: FormEvent) => {
    event.preventDefault();
    setProfileMessage(null);
    saveProfile.mutate();
  };

  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Profile &amp; Preferences</CardTitle>
          <CardDescription>
            Public API identity, ListenBrainz username, and timezone
          </CardDescription>
        </div>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSaveProfile} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="block text-sm text-muted-foreground">
                Display name
              </label>
              <Input
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <label className="block text-sm text-muted-foreground">
                Username (ListenBrainz)
              </label>
              <Input
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-sm text-muted-foreground">
              Bio / Tagline
            </label>
            <Textarea
              rows={2}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Watching, playing, reading, listening"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="block text-sm text-muted-foreground">
                Timezone (IANA)
              </label>
              {browserTimezone && browserTimezone !== timezone ? (
                <button
                  type="button"
                  onClick={() => setTimezone(browserTimezone)}
                  className="text-xs text-muted-foreground hover:text-foreground underline underline-offset-2 cursor-pointer"
                >
                  Use Browser ({browserTimezone})
                </button>
              ) : null}
            </div>
            <Combobox
              items={timezoneOptions}
              value={timezone}
              onValueChange={(next) => {
                if (next) setTimezone(next);
              }}
              autoHighlight
            >
              <ComboboxInput
                placeholder="Search timezone (e.g. Europe/London, America/New_York)…"
                aria-label="Timezone (IANA)"
                className="w-full"
              />
              <ComboboxContent>
                <ComboboxEmpty>No matching timezone found.</ComboboxEmpty>
                <ComboboxList>
                  {(tz: string) => (
                    <ComboboxItem key={tz} value={tz}>
                      {tz}
                    </ComboboxItem>
                  )}
                </ComboboxList>
              </ComboboxContent>
            </Combobox>
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            {profileMessage ? (
              <span className="text-sm text-muted-foreground">
                {profileMessage}
              </span>
            ) : null}
            <Button
              type="submit"
              variant="default"
              disabled={saveProfile.isPending}
            >
              {saveProfile.isPending ? "Saving…" : "Save Changes"}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
