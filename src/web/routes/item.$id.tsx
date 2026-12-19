import { createFileRoute } from "@tanstack/react-router";
import { ItemDetailPage } from "@/features/item/item-detail-page";

function ItemRouteComponent() {
  const { id } = Route.useParams();
  return <ItemDetailPage itemId={id} />;
}

export const Route = createFileRoute("/item/$id")({
  component: ItemRouteComponent,
});
