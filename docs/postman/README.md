# Karera API in Postman

Karera writes its own API description, so there is no separate collection to keep up to date.

1. Start Karera with `pnpm start:all`.
2. In Postman choose **Import** and enter `http://localhost:3000/api/openapi.json`. The web version of Postman needs the [desktop agent](https://learning.postman.com/docs/getting-started/basics/about-postman-agent) to reach your computer.
3. Sign in once: send `POST http://localhost:3000/api/auth/sign-in/email` with `{"email": "...", "password": "..."}` and the header `Origin: http://localhost:3000`. Postman keeps the cookie and sends it with the other requests.

Use an invented person, and do not export responses that contain a session. The readable version of the same description is at [/docs/api](http://localhost:3000/docs/api).

The automatic checks are in `apps/web/e2e/specs/api.spec.ts` and `apps/web/server/api/document.test.ts`.
