---
title: Redline kitchen sink
status: draft
owner: agent
tags: [markdown, review, sample]
updated: 2026-12-20
---

# Redline kitchen sink

This file exercises every element Redline renders. See also the [plan](PLAN.md) and the [API spec](docs/SPEC.md#endpoints).

## Text

Plain paragraph with **bold**, *italic*, ~~strikethrough~~, `inline code`, a footnote[^1] and an autolink: https://example.com.
Press <kbd>⌘</kbd> + <kbd>F</kbd> to search.

> A blockquote. Agents write; Redline reads.

## Lists

- [x] Render GFM task lists
- [ ] Show them display-only
  - nested item
  - another nested item

1. First
2. Second
3. Third

## Table

| Feature | Milestone | Status |
|---|:---:|---:|
| Reader | MVP | done |
| Change highlights | V1 | done |
| Review notes | V1.1 | done |

## Code

```ts
export function greet(name: string): string {
  // Highlighted by Shiki
  return `Hello, ${name}!`;
}
```

```python
def fib(n: int) -> int:
    return n if n < 2 else fib(n - 1) + fib(n - 2)
```

```bash
redline ./docs
```

## Mermaid

```mermaid
flowchart LR
  Agent -->|writes| File[plan.md]
  File -->|watch| Redline
  Redline -->|highlights| You
```

A broken diagram should show a clear error box:

```mermaid
flowchart LR
  A -->
```

## Math

Inline math: $E = mc^2$ and $\sum_{i=1}^{n} i = \frac{n(n+1)}{2}$.

$$
\int_0^\infty e^{-x^2}\,dx = \frac{\sqrt{\pi}}{2}
$$

## Images

Local image, relative to this file:

![Redline icon](img/redline.png)

Remote image (blocked by default): ![remote](https://example.com/remote.png)

## Raw HTML is sanitised

<script>alert('nope')</script>
<img src="x" onerror="alert('nope')">
<details><summary>Details element</summary>Hidden content.</details>

[^1]: Footnotes render at the bottom.
