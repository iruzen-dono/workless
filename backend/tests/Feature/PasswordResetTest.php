<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Auth\Notifications\ResetPassword;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Password;
use Tests\TestCase;

/**
 * Le mot de passe oublié : /auth/forgot-password envoie un lien (le broker
 * Laravel, expire 60 min), /auth/reset-password le consomme. Le lien pointe sur
 * la page SPA /reset-password, pas sur l'API.
 */
class PasswordResetTest extends TestCase
{
    use RefreshDatabase;

    public function test_forgot_password_sends_a_reset_link_to_the_spa(): void
    {
        Notification::fake();
        $user = User::factory()->create(['email' => 'reset@example.com']);

        $response = $this->postJson('/api/auth/forgot-password', ['email' => 'reset@example.com']);

        $response->assertOk();

        Notification::assertSentTo($user, ResetPassword::class, function (ResetPassword $notification) use ($user): bool {
            $mail = $notification->toMail($user);

            return str_contains((string) $mail->actionUrl, '/reset-password?token=')
                && str_contains((string) $mail->actionUrl, 'email=');
        });
    }

    public function test_forgot_password_answers_the_same_for_an_unknown_address(): void
    {
        Notification::fake();

        $known = $this->postJson('/api/auth/forgot-password', ['email' => 'reset@example.com']);
        $unknown = $this->postJson('/api/auth/forgot-password', ['email' => 'personne@example.com']);

        $known->assertOk();
        $unknown->assertOk();
        $this->assertSame($known->json(), $unknown->json());
        Notification::assertNothingSent();
    }

    public function test_a_reset_link_changes_the_password_and_revokes_open_sessions(): void
    {
        $user = User::factory()->create(['email' => 'reset2@example.com']);
        $user->createToken('api-token');
        $token = Password::createToken($user);

        $response = $this->postJson('/api/auth/reset-password', [
            'token' => $token,
            'email' => 'reset2@example.com',
            'password' => 'NouveauPass123!',
            'password_confirmation' => 'NouveauPass123!',
        ]);

        $response->assertOk();
        $this->assertTrue(Hash::check('NouveauPass123!', $user->fresh()->password));
        $this->assertDatabaseCount('personal_access_tokens', 0);

        // Le nouveau mot de passe ouvre une session, l'ancien non.
        $this->postJson('/api/auth/login', ['email' => 'reset2@example.com', 'password' => 'NouveauPass123!'])->assertOk();
        $this->postJson('/api/auth/login', ['email' => 'reset2@example.com', 'password' => 'Password123!'])->assertStatus(401);
    }

    public function test_an_invalid_token_is_refused(): void
    {
        User::factory()->create(['email' => 'reset3@example.com']);

        $response = $this->postJson('/api/auth/reset-password', [
            'token' => 'pas-un-token',
            'email' => 'reset3@example.com',
            'password' => 'NouveauPass123!',
            'password_confirmation' => 'NouveauPass123!',
        ]);

        $response->assertStatus(422);
    }

    public function test_the_command_prints_a_working_reset_link(): void
    {
        User::factory()->create(['email' => 'cmd@example.com']);

        $this->artisan('workless:reset-password', ['email' => 'cmd@example.com'])
            ->expectsOutputToContain('/reset-password?token=')
            ->assertSuccessful();
    }

    public function test_the_command_says_when_the_account_does_not_exist(): void
    {
        $this->artisan('workless:reset-password', ['email' => 'inconnu@example.com'])
            ->expectsOutputToContain('Aucun compte')
            ->assertFailed();
    }
}
