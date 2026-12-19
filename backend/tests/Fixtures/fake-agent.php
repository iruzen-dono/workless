<?php

// A stand-in for the agent binary. It reads the arguments the runner gives it
// and behaves accordingly, so the test proves argv passing (never a shell
// string) and the runner's failure handling without calling a real model.
//
// The mode arrives through -m, which the runner accepts as a model name: the
// child's environment is deliberately stripped, so it cannot be an env var.
//
// The prompt is the argument that follows -z, read by position: it is no longer
// the last one now that -m may follow it.

$prompt = '';
$mode = 'ok';

foreach ($argv as $index => $argument) {
    if ($argument === '-z' && isset($argv[$index + 1])) {
        $prompt = $argv[$index + 1];
    }

    // Claude Code's print mode: the prompt is -p's argument.
    if ($argument === '-p' && isset($argv[$index + 1])) {
        $prompt = $argv[$index + 1];
    }

    if ($argument === '-m' && isset($argv[$index + 1])) {
        $mode = $argv[$index + 1];
    }
}

if ($mode === 'fail') {
    fwrite(STDERR, 'fake agent exploded');
    exit(3);
}

// Real agents explain failures on stdout and exit non-zero (Hermes: "Model 'x'
// isn't available", exit 2). The client must report that text, not just a code.
if ($mode === 'stdout-fail') {
    echo "Model 'fake' isn't available on custom.";
    exit(2);
}

// Lets the tests assert the argv the client actually builds.
if (str_contains($prompt, '[emit:argv]')) {
    echo 'ARGV:'.json_encode($argv);
    exit(0);
}

if ($mode === 'slow') {
    sleep(5);
}

// Action protocol: the agent is asked (by the test's own prompt) to act on the
// first id it can see in its context, the way a real model would quote an id.
if (str_contains($prompt, '[emit:run]')) {
    preg_match('/#(\d+)/', $prompt, $match);
    $id = (int) ($match[1] ?? 0);

    echo "Je lance le workflow.\n\n```workless\n"
        .json_encode(['action' => 'run_workflow', 'workflow_id' => $id])
        ."\n```";
    exit(0);
}

if (preg_match('/\[emit:action=(\{.*\})\]/', $prompt, $match)) {
    echo "D'accord.\n\n```workless\n".$match[1]."\n```";
    exit(0);
}

echo 'ANSWER:'.$prompt;
