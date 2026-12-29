# Security notes

- **Secrets** live only in environment variables / a local `.env` (git-ignored). See `.env.example`.
- **Passwords** are stored as salted hashes (werkzeug scrypt); any legacy plaintext passwords are
  hashed automatically on startup. Minimum length 8; no default passwords.
- **Auth**: JWT (8h), re-checked against the database on every request; admin-only endpoints for
  create/update/delete of vehicles, drivers and deliveries; drivers can only touch their own data.
- **Login** is throttled (5 failures / 15 min per IP+email). Real-time GPS writes require a valid token
  and ownership of the vehicle.
- **Frontend** escapes all user-supplied text before rendering (XSS) and sends security headers (CSP, etc.).
- **Debug mode is off** unless `FLASK_DEBUG=true`.

Reporting a vulnerability: open a private security advisory on the GitHub repository.
