import { createFileRoute } from "@tanstack/react-router";
import { DiaryPage } from "@/features/diary/diary-page";

export const Route = createFileRoute("/diary")({
  component: DiaryPage,
});
