<?php
// Shared scenario state for a PHP host: the same contract as scripts/serve.py /api/state (demo mode).
// GET            -> {"rev":n,"state":{...}|null}
// GET ?since=n   -> waits up to POLL_SECONDS for a revision newer than n, then answers as GET
// PUT ?base=n    -> 200 {"rev":n+1}, or 409 with the current state when base is stale; ?force=1 overwrites
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

const POLL_SECONDS = 20;
const MAX_BODY = 25 * 1024 * 1024;
$dir = __DIR__ . '/data';
$file = $dir . '/state.json';
$lockFile = $dir . '/state.lock';

function out($code, $text) { http_response_code($code); echo $text; exit; }
function readState($file) {
  if (!is_file($file)) return [0, null];
  $raw = file_get_contents($file);
  $nl = strpos($raw, "\n");
  if ($nl === false) return [0, null];
  return [intval(substr($raw, 0, $nl)), substr($raw, $nl + 1)];
}
function envelope($rev, $body) { return '{"rev":' . $rev . ',"state":' . ($body === null || $body === '' ? 'null' : $body) . '}'; }
function currentRev($file) {
  clearstatcache(true, $file);
  if (!is_file($file)) return 0;
  $h = fopen($file, 'r'); $line = fgets($h); fclose($h);
  return intval($line);
}

$method = $_SERVER['REQUEST_METHOD'];
if ($method === 'GET') {
  if (isset($_GET['since'])) {
    if (!preg_match('/^\d+$/', $_GET['since'])) out(400, '{"error":"bad since"}');
    $since = intval($_GET['since']);
    if (function_exists('session_write_close')) session_write_close();
    $end = microtime(true) + POLL_SECONDS;
    while (currentRev($file) <= $since && microtime(true) < $end) usleep(500000);
  }
  [$rev, $body] = readState($file);
  out(200, envelope($rev, $body));
}

if ($method === 'PUT') {
  if (($_SERVER['HTTP_X_DHAFRA'] ?? '') !== '1') out(403, '{"error":"missing X-Dhafra header"}');
  $len = intval($_SERVER['CONTENT_LENGTH'] ?? 0);
  if ($len <= 0 || $len > MAX_BODY) out(413, '{"error":"body too large or empty"}');
  $raw = file_get_contents('php://input');
  $doc = json_decode($raw, true);
  foreach (['cases', 'observations', 'activity', 'users', 'tasks', 'crews'] as $k) {
    if (!is_array($doc) || !isset($doc[$k]) || !is_array($doc[$k])) out(400, '{"error":"not a Dhafra Guard state"}');
  }
  if (!isset($doc['meta']) || !is_array($doc['meta'])) out(400, '{"error":"not a Dhafra Guard state"}');
  $base = isset($_GET['base']) && preg_match('/^-?\d+$/', $_GET['base']) ? intval($_GET['base']) : -1;
  $force = ($_GET['force'] ?? '') === '1';
  $lock = fopen($lockFile, 'c');
  flock($lock, LOCK_EX);
  [$rev, $body] = readState($file);
  if (!$force && $body !== null && $base !== $rev) { flock($lock, LOCK_UN); out(409, envelope($rev, $body)); }
  $rev += 1;
  $tmp = $file . '.tmp';
  file_put_contents($tmp, $rev . "\n" . $raw);
  rename($tmp, $file);
  flock($lock, LOCK_UN);
  out(200, '{"rev":' . $rev . '}');
}

header('Allow: GET, PUT');
out(405, '{"error":"method not allowed"}');
