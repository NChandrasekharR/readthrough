// Links to an article, a report or a setup page belong to the app. This runs before anything is drawn.
if (/[?&](r|s|setup|demo)\b/.test(location.search) || location.hash.startsWith('#/')) location.replace('/login' + location.search + location.hash);
