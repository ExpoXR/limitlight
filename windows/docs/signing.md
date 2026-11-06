# Code signing (Windows)

LimitLight is currently **unsigned**: Windows SmartScreen shows "unknown publisher" and users click
**More info > Run anyway** (see `README.md`). Signing removes that warning once the certificate has
built reputation, and lets users verify the installer came from ExpoXR.

## How CI signs

`.github/workflows/windows.yml` passes two repository secrets to electron-builder:

| Secret | Content |
|---|---|
| `WINDOWS_CSC_LINK` | the certificate as a base64-encoded `.pfx`, or an `https://` URL to it |
| `WINDOWS_CSC_KEY_PASSWORD` | the `.pfx` password |

When `WINDOWS_CSC_LINK` is set, electron-builder signs `LimitLight.exe`, the uninstaller and the
installer (SHA-256, RFC 3161 timestamp), and the **Verify signature** step fails the build unless
`Get-AuthenticodeSignature` reports `Valid`. When it is not set, the build stays unsigned and the
verify step is skipped. Nothing else changes.

## Getting a certificate

- An **OV or EV code-signing certificate** from a CA (issued to ExpoXR). Since 2023 CAs ship these on
  hardware tokens or cloud HSMs only; a token-bound key cannot be exported to a `.pfx`. In that case
  use the CA's cloud signing service or **Azure Trusted Signing** and replace the `CSC_*` secrets with
  electron-builder's `win.azureSignOptions` (endpoint, account, certificate profile) plus
  `AZURE_TENANT_ID` / `AZURE_CLIENT_ID` / `AZURE_CLIENT_SECRET` secrets.
- Keep the private key out of the repository, laptops and logs. Only the CI secret store (or the
  signing service) may hold it.

## Rotation

1. Add the new certificate as `WINDOWS_CSC_LINK` / `WINDOWS_CSC_KEY_PASSWORD` before the old one expires.
2. Tag a release and check **Digital Signatures** on the installer shows the new certificate.
3. Revoke or delete the old certificate. Timestamped signatures stay valid after expiry.

## Updates

Automatic updates are deliberately not built yet: they need signed artifacts to verify. Add them
(electron-updater with GitHub releases, signature check) after the first signed release.
