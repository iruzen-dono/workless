<?php

namespace Tests\Feature;

use Illuminate\Routing\Route as RoutingRoute;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Route;
use Tests\TestCase;

/**
 * docs/api.md is written by hand, so it rots: it claimed 50 routes while the
 * app served 53, then 55, and the reader had no way to tell. Two guards, both
 * mechanical: the count in the header, and the route index below it — adding a
 * route without documenting it fails here instead of shipping a page that
 * contradicts the router (#15).
 */
class DocumentationTest extends TestCase
{
    public function test_the_documented_api_route_count_matches_the_router(): void
    {
        $documented = $this->documentedRouteCount();

        $this->assertNotNull($documented, 'docs/api.md no longer states the API route count.');

        $actual = $this->apiRoutes()->count();

        $this->assertSame(
            $actual,
            $documented,
            "docs/api.md says {$documented} routes but the router has {$actual}: update the count."
        );
    }

    public function test_every_api_route_is_listed_in_the_route_index(): void
    {
        $doc = (string) file_get_contents(base_path('../docs/api.md'));

        $missing = $this->apiRoutes()
            ->reject(fn (RoutingRoute $route) => str_contains($doc, $this->documentedLine($route)))
            ->map(fn (RoutingRoute $route) => $this->documentedLine($route))
            ->values()
            ->all();

        $this->assertSame(
            [],
            $missing,
            "docs/api.md is missing these routes (add them to the route index):\n- ".implode("\n- ", $missing)
        );
    }

    /**
     * @return Collection<int, RoutingRoute>
     */
    private function apiRoutes()
    {
        return collect(Route::getRoutes()->getRoutes())
            ->filter(fn (RoutingRoute $route) => str_starts_with($route->uri(), 'api/'))
            ->values();
    }

    /** The exact row the route index uses: `| GET | `/api/...` |`. */
    private function documentedLine(RoutingRoute $route): string
    {
        $method = $route->methods()[0];

        return '| '.$method.' | `/'.$route->uri().'` |';
    }

    private function documentedRouteCount(): ?int
    {
        // base_path() is backend/; the docs live at the repository root.
        $doc = file_get_contents(base_path('../docs/api.md'));

        if ($doc === false || preg_match('/#\s*(\d+)\s+routes?\b/', $doc, $matches) !== 1) {
            return null;
        }

        return (int) $matches[1];
    }
}
