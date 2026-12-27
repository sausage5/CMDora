# Security

## Supported versions

Only the latest release receives security fixes.

## Report a vulnerability

Please do not open a public issue. On GitHub, open this repository's **Security** tab and choose **Report a vulnerability**. If that button is missing, open an issue that only asks for a private way to contact the maintainer, without any details.

Please include:

- the CMDora and Windows versions
- the steps to reproduce the problem
- what an attacker could do with it

This is a volunteer project, so there is no guaranteed response time.

## What to expect from CMDora

CMDora runs PowerShell with your own permissions, so commands can do anything you can do. Its confirmation for destructive commands recognizes common patterns and is not a security boundary.

These would be vulnerabilities:

- a command running without a click or key press from the user
- terminal output or a settings file causing code to run in CMDora's interface
- opening a program without the confirmation it should have
