<?php

namespace App\Console\Commands;

use App\Models\User;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Password;

/**
 * Imprime un lien de réinitialisation pour un compte.
 *
 * Le recours quand l'instance n'a pas de SMTP configuré (MAIL_MAILER=log par
 * défaut) : le formulaire /forgot-password enverrait un mail que personne ne
 * reçoit, l'admin a le shell et ce lien vaut le mail (60 min, un usage).
 */
class ResetPasswordCommand extends Command
{
    protected $signature = 'workless:reset-password {email : Adresse du compte}';

    protected $description = 'Print a password-reset link for an account (valid 60 minutes).';

    public function handle(): int
    {
        $email = (string) $this->argument('email');
        $user = User::where('email', $email)->first();

        if (! $user) {
            $this->error("Aucun compte pour {$email}.");

            return self::FAILURE;
        }

        $token = Password::createToken($user);
        $url = rtrim((string) config('workless.frontend_url'), '/')
            .'/reset-password?token='.$token.'&email='.urlencode($email);

        $this->info('Lien de réinitialisation (valide 60 minutes) :');
        $this->line($url);

        return self::SUCCESS;
    }
}
