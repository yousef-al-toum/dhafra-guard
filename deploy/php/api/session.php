<?php
// Demo mode on a PHP host: anyone may pick a demo role; there are no accounts here.
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
echo '{"mode":"demo","accounts":false,"user":null}';
