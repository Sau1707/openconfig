import { existsSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { decodePCM } from "./session.ts"

/** Only commit complete words; the beam can revise the trailing word. */
export function voxNexus(emit: (text: string) => void) {
  const directory = join(process.env.XDG_CACHE_HOME ?? join(homedir(), ".cache"), "opencode-dicated", "voxnexus", "int8")
  const [encoder, decoder, joiner, tokens] = ["encoder.onnx", "decoder.onnx", "joiner.onnx", "tokens.txt"]
    .map(file => join(directory, file))
  if (![encoder, decoder, joiner, tokens].every(file => existsSync(file))) return
  const { OnlineRecognizer } = require("sherpa-onnx-node")
  const recognizer = new OnlineRecognizer({
    featConfig: { sampleRate: 16000, featureDim: 80 },
    modelConfig: { transducer: { encoder, decoder, joiner }, tokens, numThreads: 2, provider: "cpu" },
    decodingMethod: "modified_beam_search", maxActivePaths: 4,
    enableEndpoint: true, rule2MinTrailingSilence: 0.6, rule3MinUtteranceLength: 30,
  })
  const stream = recognizer.createStream()
  let committed = 0
  let spoken = false
  let pending = Buffer.alloc(0)

  function update(final: boolean) {
    const text: string = recognizer.getResult(stream).text.trim()
    const words = text.split(/\s+/)
    const end = final ? words.length : words.length - 1
    const next = words.slice(committed, end).join(" ")
    if (!next) return
    emit(spoken && !/^[.,?!:;]/.test(next) ? ` ${next}` : next)
    spoken = true
    committed = end
  }

  function decode() {
    while (recognizer.isReady(stream)) {
      recognizer.decode(stream)
      const endpoint = recognizer.isEndpoint(stream)
      update(endpoint)
      if (endpoint) {
        recognizer.reset(stream)
        committed = 0
      }
    }
  }

  return {
    push(chunk: Buffer) {
      const bytes = pending.length ? Buffer.concat([pending, chunk]) : chunk
      pending = bytes.length % 2 ? Buffer.from(bytes.subarray(-1)) : Buffer.alloc(0)
      if (bytes.length < 2) return
      stream.acceptWaveform({ sampleRate: 16000, samples: decodePCM(bytes) })
      decode()
    },
    flush() {
      stream.acceptWaveform({ sampleRate: 16000, samples: new Float32Array(16000) })
      stream.inputFinished()
      decode()
      update(true)
    },
  }
}
