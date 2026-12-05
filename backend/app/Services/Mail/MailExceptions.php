<?php

namespace App\Services\Mail;

use RuntimeException;

/** The step needs a mailbox and the workspace has none connected. */
class MailNotConfiguredException extends RuntimeException {}

/** The folder or the uid the step names does not exist. */
class MailNotFoundException extends RuntimeException {}

/** A value the step was given cannot be read (a date, a port). */
class MailConfigurationException extends RuntimeException {}
