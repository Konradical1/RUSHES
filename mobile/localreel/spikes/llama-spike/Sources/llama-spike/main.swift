// usage: llama-spike <model.gguf> [--cpu] [--seed N]
// Writes the roast lines for four beats of one invented reel with the small-model prompt (system, few-shot turns, the beat) and prints
// each line with its speed. --cpu runs with no Metal, as the iOS Simulator does.
import Foundation
import LlamaWriter

let args = CommandLine.arguments
guard args.count > 1 else { print("usage: llama-spike <model.gguf> [--cpu] [--seed N]"); exit(2) }
let cpu = args.contains("--cpu")
let seed = args.firstIndex(of: "--seed").flatMap { UInt32(args[$0 + 1]) } ?? 7

let system = """
You are the voice of a roast reel: a loud friend from the block teasing a friend to their face about what they are doing in the shot. \
Talk to them as "you", present tense, plain street English.
Never mention a body, face, hair, clothes, family or money. Never a name, never he or she. No emojis, no hashtags, no quotation marks.
Reply with the one line only.
"""
let kinds = [
    "hook": "Start exactly \"Boy, if you don't get your\", then two words made from the hour and what they are doing, then \"ass—\". Stop there.",
    "think": "Say what they are doing, then \"thinking you\" and the thing they think it makes them, picked for this shot.",
    "clash": "Name two things in this shot that do not belong together, said flat as an accusation.",
    "fact": "Say the most boring true thing they are doing, with the day or hour on the end, as if it were a crime.",
    "chain": "Start \"Look at you\", then two made-up words ending in \"-ass\" (like \"rim-missing-ass\"), then a plain fact about the shot. No commas.",
    "payoff": "Start \"Off that\" and name the object of the running joke. Nothing after the object.",
]
func beat(_ shot: String, _ taken: String, _ kind: String, _ cap: Int, joke: String? = nil) -> String {
    "Shot: \(shot). Taken \(taken).\(joke.map { "\nRunning joke: \($0)." } ?? "")\nLine: \(kinds[kind]!)\nAt most \(cap) words."
}
let fewShot: [(String, String)] = [
    (beat("a person folds laundry on a bed at night, very slowly", "Monday, about 1 am", "hook", 10, joke: "the laundry"), "Boy, if you don't get your 1am sock-folding ass—"),
    (beat("a person tunes a guitar for a long time in a bedroom and never plays it", "Sunday, about 4 pm", "think", 12), "Tuning that guitar all afternoon thinking you on tour."),
    (beat("a person in a suit skateboards down an empty parking garage ramp", "Friday, about 9 pm", "clash", 12), "A whole business suit on a skateboard in a parking garage."),
    (beat("a person waters one small cactus with a big watering can", "Wednesday, about 7 am", "fact", 12), "Watering a cactus at seven in the morning on a Wednesday."),
    (beat("a person falls off the bed onto the laundry pile", "Monday, about 1 am", "payoff", 5, joke: "the laundry"), "Off that laundry."),
]
let beats = [
    ("hook", beat("a person in a hoodie hits a drum kit hard in a garage, one stick flying off", "Tuesday, about 11 pm", "hook", 10, joke: "the drum kit")),
    ("think", beat("a person stirs one small pot on a stove with a giant wooden spoon", "Wednesday, about 8 pm", "think", 12)),
    ("chain", beat("a person throws a basketball at a hoop in an empty gym and misses the rim completely", "Monday, about 6 pm", "chain", 14)),
    ("payoff", beat("the person stands up from the drum kit and takes a long bow to an empty garage", "Tuesday, about 11 pm", "payoff", 5, joke: "the drum kit")),
]

if args.contains("--info") { print(LlamaWriter.systemInfo) }
do {
    let writer = try LlamaWriter(modelPath: args[1], gpuLayers: cpu ? 0 : nil)
    print(String(format: "loaded %@ in %.2f s (%@)", (args[1] as NSString).lastPathComponent, writer.loadSeconds, cpu ? "CPU" : "Metal"))
    var options = GenerationOptions()
    options.seed = seed
    for (role, user) in beats {
        let messages = [ChatMessage(.system, system)] + fewShot.flatMap { [ChatMessage(.user, $0.0), ChatMessage(.assistant, $0.1)] } + [ChatMessage(.user, user)]
        let g = try writer.generate(messages, options: options)
        print(String(format: "%-6@ %@\n       %d prompt tokens in %.2f s, %d tokens at %.1f tok/s", role, g.text, g.promptTokens, g.promptSeconds, g.tokens, g.tokensPerSecond))
    }
} catch {
    print("error: \(error)")
    exit(1)
}
