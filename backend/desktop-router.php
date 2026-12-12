<?php

declare(strict_types=1);

$publicDir = realpath(__DIR__.'/public');
if ($publicDir === false) {
    http_response_code(500);
    echo 'Public directory not found.';
    exit(1);
}

$envSpaDir = getenv('DESKTOP_SPA_DIR');
$spaDir = is_string($envSpaDir) && $envSpaDir !== '' ? (realpath($envSpaDir) ?: $publicDir) : $publicDir;

$uriPath = rawurldecode((string) (parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/'));

if ($uriPath === '/api' || str_starts_with($uriPath, '/api/') || $uriPath === '/up') {
    require $publicDir.'/index.php';

    return true;
}

if ($uriPath !== '/') {
    $relativePath = ltrim($uriPath, '/');
    $candidateInSpa = realpath($spaDir.DIRECTORY_SEPARATOR.$relativePath);
    if (
        $candidateInSpa !== false
        && str_starts_with($candidateInSpa, $spaDir.DIRECTORY_SEPARATOR)
        && is_file($candidateInSpa)
    ) {
        if ($spaDir === $publicDir) {
            return false;
        }

        $extension = strtolower(pathinfo($candidateInSpa, PATHINFO_EXTENSION));
        $mimeTypes = [
            'js' => 'application/javascript; charset=UTF-8',
            'mjs' => 'application/javascript; charset=UTF-8',
            'css' => 'text/css; charset=UTF-8',
            'html' => 'text/html; charset=UTF-8',
            'json' => 'application/json; charset=UTF-8',
            'svg' => 'image/svg+xml',
            'png' => 'image/png',
            'jpg' => 'image/jpeg',
            'jpeg' => 'image/jpeg',
            'webp' => 'image/webp',
            'ico' => 'image/x-icon',
            'woff2' => 'font/woff2',
            'woff' => 'font/woff',
            'ttf' => 'font/ttf',
        ];
        $mime = $mimeTypes[$extension] ?? (function_exists('mime_content_type') ? mime_content_type($candidateInSpa) : 'application/octet-stream');
        header('Content-Type: '.$mime);
        header('Content-Length: '.(string) filesize($candidateInSpa));
        readfile($candidateInSpa);

        return true;
    }

    $candidateInPublic = realpath($publicDir.DIRECTORY_SEPARATOR.$relativePath);
    if (
        $candidateInPublic !== false
        && str_starts_with($candidateInPublic, $publicDir.DIRECTORY_SEPARATOR)
        && is_file($candidateInPublic)
    ) {
        return false;
    }
}

$spaIndex = $spaDir.DIRECTORY_SEPARATOR.'index.html';
if (is_file($spaIndex)) {
    header('Content-Type: text/html; charset=UTF-8');
    header('Cache-Control: no-cache, no-store, must-revalidate');
    readfile($spaIndex);

    return true;
}

require $publicDir.'/index.php';

return true;
