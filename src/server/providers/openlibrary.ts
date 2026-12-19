import {
  fetchWithTimeout,
  type FetchLike,
  type ProviderMediaCandidate,
} from "./types.js";

const OPEN_LIBRARY_SEARCH_URL = "https://openlibrary.org/search.json";

type OpenLibraryDoc = {
  key?: string;
  title?: string;
  author_name?: string[];
  first_publish_year?: number;
  cover_i?: number;
  number_of_pages_median?: number;
};

export type OpenLibraryProvider = {
  readonly configured: boolean;
  searchBooks: (query: string) => Promise<ProviderMediaCandidate[]>;
};

export function createOpenLibraryProvider(options?: {
  apiContact?: string;
  fetchImpl?: FetchLike;
}): OpenLibraryProvider {
  const fetchImpl = options?.fetchImpl ?? fetch;
  const contact = options?.apiContact?.trim() || "self-hosted";
  const userAgent = `scrobbl/0.1 (${contact})`;

  const searchBooks = async (
    query: string,
  ): Promise<ProviderMediaCandidate[]> => {
    const params = new URLSearchParams({
      q: query,
      fields:
        "key,title,author_name,first_publish_year,cover_i,number_of_pages_median",
      limit: "10",
    });
    const response = await fetchWithTimeout(
      fetchImpl,
      `${OPEN_LIBRARY_SEARCH_URL}?${params.toString()}`,
      {
        headers: {
          "User-Agent": userAgent,
          Accept: "application/json",
        },
      },
    );
    if (!response.ok) {
      throw new Error(`Open Library request failed (${response.status})`);
    }
    const data = (await response.json()) as { docs?: OpenLibraryDoc[] };
    return (data.docs ?? [])
      .filter((doc) => Boolean(doc.key && doc.title))
      .slice(0, 10)
      .map((doc) => {
        const authors = (doc.author_name ?? []).filter(Boolean);
        return {
          kind: "book",
          provider: "openlibrary",
          externalId: doc.key!,
          title: doc.title!.trim(),
          subtitle: authors.length ? authors.slice(0, 2).join(", ") : null,
          year:
            typeof doc.first_publish_year === "number"
              ? doc.first_publish_year
              : null,
          posterUrl:
            typeof doc.cover_i === "number"
              ? `https://covers.openlibrary.org/b/id/${doc.cover_i}-L.jpg`
              : null,
          runtimeMinutes: null,
          pageCount:
            typeof doc.number_of_pages_median === "number" &&
            doc.number_of_pages_median > 0
              ? Math.round(doc.number_of_pages_median)
              : null,
          episodeCount: null,
          metadata: authors.length ? { authors } : null,
        };
      });
  };

  return {
    configured: true,
    searchBooks,
  };
}
