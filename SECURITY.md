# Security Policy

## Reporting a vulnerability

Please do not open public GitHub issues for suspected security vulnerabilities.

Do not attach prompts, saved answers, raw logs, configuration files or credentials. If you have no private contact, ask for a private channel in [Q&A](https://github.com/ChrisChen667788/Your-First-LLM-Studio/discussions/categories/q-a) without describing the issue or the affected setup. The discussion itself is public.

安全问题请私下联系维护者。没有私下联系方式时，只在问答区询问如何建立私密联系。公开页面请勿提供问题细节、原始日志、模型输入输出、配置或凭据。

Share the following only after a private channel is established.

- a description of the issue
- impact assessment
- reproduction steps
- suggested mitigation if available

## Supported scope

This project includes:

- local model gateway code
- agent tool execution logic
- benchmark runtime and progress handling
- UI flows that expose or control local and remote inference

## Secret handling

- Keep secrets in `.env.local`
- Never commit live API keys
- Public examples should use placeholders only
