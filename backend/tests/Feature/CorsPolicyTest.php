<?php

namespace Tests\Feature;

use Tests\TestCase;

/**
 * backend/config/cors.php lists the browser origins that may read an /api
 * response. Before the file existed Laravel answered `Access-Control-Allow-Origin: *`
 * to every origin.
 */
class CorsPolicyTest extends TestCase
{
    public function test_an_unknown_origin_gets_no_allow_origin_header(): void
    {
        $response = $this->withHeaders(['Origin' => 'https://evil.example'])
            ->getJson('/api/steps/types');

        $response->assertHeaderMissing('Access-Control-Allow-Origin');
    }

    public function test_the_configured_origin_is_allowed(): void
    {
        $response = $this->withHeaders(['Origin' => 'http://localhost:3000'])
            ->getJson('/api/steps/types');

        $response->assertHeader('Access-Control-Allow-Origin', 'http://localhost:3000');
    }
}
