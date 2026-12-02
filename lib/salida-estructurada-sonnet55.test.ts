import { createAnthropic } from "@ai-sdk/anthropic"
import { generateText, Output } from "ai"
import { describe, expect, it } from "vitest"
import { z } from "zod"

/**
 * Mismo fallo que social-listening (reporte bceaf67b, 1-dic-2026): el análisis falla con 400 de Anthropic.
 *
 * Causa: @ai-sdk/anthropic 3.0.74 no conocía `claude-sonnet-5-5`, así que para `Output.object`
 * NO usaba la salida estructurada nativa sino una herramienta "json" forzada con
 * `tool_choice: { type: "any" }`, que Sonnet 5.5 rechaza con 400 (forced tool use no soportado).
 * Además le ponía un tope de 4.096 tokens de salida a un modelo que no conocía.
 *
 * Este test captura el cuerpo que el SDK enviaría a la API (sin llamar a Anthropic) y exige
 * que no fuerce herramientas.
 */
describe("salida estructurada con claude-sonnet-5-5", () => {
  it("no fuerza tool_choice any/tool y usa la salida estructurada nativa", async () => {
    let cuerpo: Record<string, unknown> | undefined

    const proveedor = createAnthropic({
      apiKey: "clave-de-prueba",
      fetch: async (_url, init) => {
        cuerpo = JSON.parse(String(init?.body))
        return new Response(
          JSON.stringify({
            id: "msg_test",
            type: "message",
            role: "assistant",
            model: "claude-sonnet-5-5",
            content: [{ type: "text", text: JSON.stringify({ resumen: "ok" }) }],
            stop_reason: "end_turn",
            stop_sequence: null,
            usage: { input_tokens: 10, output_tokens: 5 },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        )
      },
    })

    // La respuesta simulada es la de salida nativa; si el SDK usa la herramienta forzada, el
    // parseo de la respuesta falla también, pero lo que importa es el cuerpo que se envió.
    await generateText({
      model: proveedor("claude-sonnet-5-5"),
      output: Output.object({ schema: z.object({ resumen: z.string() }) }),
      prompt: "hola",
    }).catch(() => undefined)

    expect(cuerpo).toBeDefined()
    const toolChoice = cuerpo!.tool_choice as { type?: string } | undefined
    expect(["any", "tool"]).not.toContain(toolChoice?.type)
    expect(JSON.stringify(cuerpo!.output_config ?? cuerpo!.output_format ?? null)).toContain("json_schema")
    expect(cuerpo!.max_tokens).not.toBe(4096)
  })
})
