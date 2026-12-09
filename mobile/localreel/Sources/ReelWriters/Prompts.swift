import Foundation

// THE PROMPTS for small models (Apple's on-device model, Gemma on llama.cpp), one readable place. Stage 1 (spikes/llama-spike) found
// that the engine's long job texts make a small model copy their examples word for word; a short instruction per kind of line plus
// about five example exchanges on OTHER subjects fixed it. So: a short system text per genre, one line of instruction per kind, five
// examples per kind about shots no roll of ours has, and the shot itself as a fact list the line may only rephrase (the chain checks
// every noun against it). One line per call; WriterChain asks for a few and keeps the best (code scores them, the model picks).
// Round 2 (2026-12-09): the roast is aimed at what they do ("tease the action, not the person": Apple's guardrails pass it, and it is
// the owner's rule anyway); the examples are as good as the lines we want back, since a small model writes at the level it is shown.

public enum Prompts {
    public static func system(_ kind: LineKind) -> String {
        if kind.isCaption {
            return """
            You write one caption for a short video of a friend's day, as the friend who filmed it texting the group chat: lowercase, \
            plain, a few words. Say what the moment is about (what someone is going for, what came before), never a list of what the \
            picture shows. Never a pose, a face, a body or clothes. No names, no he or she, no "you", no exclamation marks, no dashes, \
            no emojis. Use only the facts given: add no thing, place or action. Reply with the caption only.
            """
        }
        return """
        You write one line for a roast video: a loud friend teasing a friend to their face about what they are doing in this shot. \
        Say "you", present tense, plain street English. Tease the action, the thing, the place or the time, never the person: no body, \
        face, hair, clothes, family or money. Never a pose, a gesture, the camera or a selfie. No names, no he or she, no "like a", no \
        lists. Use only the facts given: add no thing, place or action. Reply with the line only.
        """
    }

    /// One line of instruction per kind.
    public static func instruction(_ kind: LineKind, opener: String?) -> String {
        switch kind {
        case .hook: return "Start \"Boy, if you don't get your\", then two describing words joined by hyphens: the first from the day and the part of the day (or the hour), the second from the thing and what they do with it. End with \"ass—\"."
        case .think: return "Say what they are doing, then \"thinking you\" and what they think it makes them (a headliner, a chef, a pro), picked for this exact shot. No commas, no \"-ass\"."
        case .clash: return "Put two true things of this shot side by side, flat, so they clash: the thing against the place, the thing against the hour, or the effort against how small the thing is. No commas, no \"-ass\"."
        case .fact: return "Say the dullest true thing they are doing and end on its day or hour, as if that were the crime. No commas, no \"-ass\"."
        case .chain: return "Start \"\(opener ?? "Look at you")\", then two made-up describing words from the thing, the place or what they do, each ending in \"-ass\", then a few plain words of what they do. No commas, never the day or the hour."
        case .chat: return "Quote one chat line exactly, in quotation marks, then two or three words of your own that answer it. No \"-ass\"."
        case .payoff: return "Say \"Off that\" and the running joke. Nothing after it."
        case .capHook: return "Three to seven words: what someone is about to go for, so the viewer wants to see how it ends. It may start with the hour (\"9 pm.\"). Never how it ends."
        case .capSetup: return "Two to six words: the one fact the ending turns on. Never a day or an hour. If nothing fits, reply none."
        case .capOdd: return "Two to five words: one true thing the picture cannot show (words someone says, words written, a sound). Never a day or an hour. If nothing fits, reply none."
        case .other: return "Write the line this row asks for."
        }
    }

    /// The user turn for one line.
    /// "beat 3: the line is 9 words" -> "the line is 9 words" (a small model copies "beat 3" into its caption).
    static func unlabel(_ s: String) -> String { s.replacingOccurrences(of: #"^(?:beat \d+|the hook|the payoff):\s*"#, with: "", options: .regularExpression) }

    /// The engine's row, without what no line may say (a pose, the camera): a small model says back what it is shown.
    static func scrub(_ s: String) -> String {
        var t = s.replacingOccurrences(of: Checks.pose, with: "", options: [.regularExpression, .caseInsensitive])
        t = t.replacingOccurrences(of: #"\b(?:(?:in)?to|at|toward|towards|into|in front of|close to|near|from) (?:the |a )?(?:lens|camera)\b"#, with: "", options: [.regularExpression, .caseInsensitive])
        t = t.replacingOccurrences(of: #"\b(?:mirror )?selfies?\b"#, with: "picture", options: [.regularExpression, .caseInsensitive])
        t = t.replacingOccurrences(of: #"\b(?:the )?(?:lens|camera)\b"#, with: "phone", options: [.regularExpression, .caseInsensitive])
        // faces and looks out too: a small model repeats "deadpan stare" and "tongue out" straight back
        t = t.replacingOccurrences(of: #"\b(?:with )?(?:a |an |their |his |her )?(?:flat|deadpan|wide|blank|small|big)?\s*(?:expression|stare|grin|smile|face|look)\b"#, with: "", options: [.regularExpression, .caseInsensitive])
        t = t.replacingOccurrences(of: #",?\s*(?:mouth|eyes|tongue|lips|head|cheeks?)\b[^,.;]*"#, with: "", options: [.regularExpression, .caseInsensitive])
        return t.replacingOccurrences(of: #"\s{2,}"#, with: " ", options: .regularExpression).trimmingCharacters(in: CharacterSet(charactersIn: " ,"))
    }

    public static func user(_ job: LineJob, feedback: [String] = []) -> String {
        user(shot: scrub(Facts.clean(job.facts.sentence)), facts: job.facts.list + (job.kind == .chat ? job.facts.chat.map { "chat line: \"\($0)\"" } : []),
             kind: job.kind, cap: job.cap, joke: [.hook, .payoff].contains(job.kind) ? job.joke : nil, opener: job.opener, task: job.kind == .other ? job.task : nil)
            + (said(feedback).isEmpty ? "" : "\nAlready said in the reel, so use none of these words: \(said(feedback).joined(separator: ", ")).")
            + (broke(feedback).isEmpty ? "" : "\nYour last line broke this: \(broke(feedback).prefix(2).map(unlabel).joined(separator: "; ")). Write a new line.")
    }

    /// WriterChain passes the reel's used words as one "said: a, b" entry of the feedback (the drafters' only channel).
    static let saidTag = "said: "
    static func said(_ f: [String]) -> [String] { f.first { $0.hasPrefix(saidTag) }.map { $0.dropFirst(saidTag.count).split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) } } ?? [] }
    static func broke(_ f: [String]) -> [String] { f.filter { !$0.hasPrefix(saidTag) } }

    static func user(shot: String, facts: [String], kind: LineKind, cap: Int, joke: String? = nil, opener: String? = nil, task: String? = nil) -> String {
        """
        Shot: \(shot)
        Facts: \(facts.isEmpty ? "none" : facts.joined(separator: "; "))\(joke.map { "\nRunning joke: \($0)" } ?? "")
        Line: \(task ?? instruction(kind, opener: opener))
        At most \(cap) words.
        """
    }

    /// The model picks one of the clean candidates (WriterChain): one number back.
    static let pickSystem = "You judge short lines for a video. You answer with one number and nothing else."
    static func pickUser(_ job: LineJob, _ lines: [String]) -> String {
        let goal = job.kind.isCaption ? "the one a friend would most want to send: about the moment, not a list of what is in the picture"
            : "the funniest tease of what they are doing that a friend would say out loud"
        return """
        Shot: \(scrub(Facts.clean(job.facts.sentence)))
        Facts: \(job.facts.list.joined(separator: "; "))
        Lines:
        \(lines.enumerated().map { "\($0.offset + 1). \($0.element)" }.joined(separator: "\n"))
        Which line is \(goal), and still true to the facts? Reply with its number.
        """
    }

    /// Five example exchanges per kind, on subjects no roll of ours has (so a copied example is also an ungrounded one).
    public static func examples(_ kind: LineKind) -> [(String, String)] {
        typealias E = (shot: String, facts: [String], cap: Int, joke: String?, opener: String?, line: String)
        let list: [E]
        switch kind {
        case .hook: list = [
            ("a person folds laundry on a bed", ["what they do: folding the laundry", "the thing: laundry", "the day: Monday", "the hour: 1 am", "part of the day: night"], 10, "laundry", nil, "Boy, if you don't get your Monday-night sock-folding ass—"),
            ("a person tunes a guitar in a bedroom", ["what they do: tuning a guitar", "the thing: guitar", "the day: Sunday", "the hour: 4 pm", "part of the day: afternoon"], 10, "guitar", nil, "Boy, if you don't get your Sunday-afternoon guitar-tuning ass—"),
            ("a person waters a cactus", ["what they do: watering a cactus", "the thing: cactus", "the day: Wednesday", "the hour: 7 am", "part of the day: morning"], 10, "cactus", nil, "Boy, if you don't get your 7am cactus-watering ass—"),
            ("two people push a shopping cart in a parking lot", ["what they do: pushing a shopping cart", "the thing: shopping cart", "the place: a parking lot", "the hour: 11 pm", "part of the day: night"], 10, "shopping cart", nil, "Boy, if you don't get your late-night cart-pushing ass—"),
            ("a person stirs a pot of soup in a kitchen", ["what they do: stirring a pot", "the thing: soup", "the place: a kitchen", "the day: Friday", "the hour: 6 pm", "part of the day: evening"], 10, "soup", nil, "Boy, if you don't get your Friday-evening soup-stirring ass—")]
        case .think: list = [
            ("a person tunes a guitar and never plays it", ["what they do: tuning a guitar", "the thing: guitar", "the day: Sunday", "what is funny: tunes it and never plays"], 12, nil, nil, "Tuning that guitar on a Sunday thinking you on tour"),
            ("a person stirs a small pot with a big wooden spoon", ["what they do: stirring a pot", "the thing: pot", "also there: wooden spoon", "the place: a kitchen"], 12, nil, nil, "Stirring one little pot thinking you a head chef"),
            ("a person waters a cactus", ["what they do: watering a cactus", "the thing: cactus"], 10, nil, nil, "Out here watering a cactus thinking you a farmer"),
            ("a person bounces a tennis ball against a wall", ["what they do: bouncing a tennis ball", "the thing: tennis ball", "the place: a garage"], 12, nil, nil, "Bouncing a tennis ball in a garage thinking you a pro"),
            ("a person reads a map at a bus stop", ["what they do: reading a map", "the thing: map", "the place: a bus stop"], 10, nil, nil, "Reading a map at a bus stop thinking you an explorer")]
        case .clash: list = [
            ("a person skateboards down a parking garage ramp", ["what they do: skateboarding", "the thing: skateboard", "the place: a parking garage", "the hour: 9 pm"], 12, nil, nil, "A skateboard in a parking garage at 9 pm"),
            ("a person does push-ups next to a birthday cake", ["what they do: doing push-ups", "the thing: birthday cake", "the place: a kitchen"], 10, nil, nil, "Push-ups right next to a birthday cake"),
            ("a person sets up a tent in a living room", ["what they do: setting up a tent", "the thing: tent", "the place: a living room"], 10, nil, nil, "A whole tent in a living room"),
            ("three people play cards on a beach", ["what they do: playing cards", "the thing: cards", "the place: a beach", "people in it: 3"], 10, nil, nil, "Three of you at a beach and it's cards"),
            ("a person scrubs one spoon for a long time", ["what they do: scrubbing a spoon", "the thing: spoon", "the hour: 2 am", "what is funny: all that effort on one spoon"], 10, nil, nil, "Max effort on one spoon at 2 am")]
        case .fact: list = [
            ("a person waters a cactus", ["what they do: watering a cactus", "the thing: cactus", "the day: Wednesday", "the hour: 7 am"], 12, nil, nil, "Watering a cactus at 7 am on a Wednesday"),
            ("a person sits in a parked car eating fries", ["what they do: eating fries", "the thing: fries", "the place: a car", "the day: Thursday"], 10, nil, nil, "Eating fries in a parked car on a Thursday"),
            ("a person folds towels", ["what they do: folding towels", "the thing: towels", "the hour: 11 pm"], 10, nil, nil, "Folding towels at 11 pm"),
            ("a person waits at a bus stop", ["what they do: waiting for a bus", "the place: a bus stop", "the day: Sunday", "the hour: 8 am"], 10, nil, nil, "Waiting for a bus on a Sunday morning"),
            ("ten people stand in a row in a park", ["what they do: standing in a row", "the place: a park", "the day: Saturday", "people in it: 10"], 12, nil, nil, "Ten of you standing in a row in a park on a Saturday")]
        case .chain: list = [
            ("a person throws a basketball at a hoop and misses the rim", ["what they do: throwing a basketball", "the thing: basketball", "the place: a gym"], 10, nil, "Look at you", "Look at you rim-missing-ass gym-ass throwing bricks"),
            ("a person carries six grocery bags at once", ["what they do: carrying grocery bags", "the thing: grocery bags", "the place: a parking lot"], 9, nil, "Out here", "Out here bag-carrying-ass parking-lot-ass making one trip"),
            ("a person paints a fence", ["what they do: painting a fence", "the thing: fence", "the place: a yard", "also there: brush"], 9, nil, "Talking about", "Talking about fence-painting-ass yard-ass with one brush"),
            ("a person vacuums a car", ["what they do: vacuuming a car", "the thing: vacuum", "the place: a driveway"], 9, nil, "Look at you", "Look at you vacuum-holding-ass driveway-ass cleaning one seat"),
            ("two people build a sandcastle", ["what they do: building a sandcastle", "the thing: sandcastle", "the place: a beach", "also there: bucket", "people in it: 2"], 9, nil, "Out here", "Out here sandcastle-building-ass bucket-ass digging at the beach")]
        case .chat: list = [
            ("a chat", ["chat line: \"you are not running a marathon\"", "chat line: \"bet\""], 3, nil, nil, "\"you are not running a marathon\" Says who."),
            ("a chat", ["chat line: \"don't burn the kitchen down\""], 3, nil, nil, "\"don't burn the kitchen down\" No promises."),
            ("a chat", ["chat line: \"bring the speaker\"", "chat line: \"which one\""], 3, nil, nil, "\"bring the speaker\" Oh it's on."),
            ("a chat", ["chat line: \"you can't even swim\""], 3, nil, nil, "\"you can't even swim\" Watch this."),
            ("a chat", ["chat line: \"is that a new haircut\"", "chat line: \"leave me alone\""], 3, nil, nil, "\"leave me alone\" Noted.")]
        case .payoff: list = [
            ("a person falls off the bed onto the laundry pile", ["what they do: falling onto the laundry", "the thing: laundry"], 5, "laundry", nil, "Off that laundry."),
            ("a person drops the guitar pick inside the guitar", ["what they do: dropping a pick", "the thing: guitar"], 5, "guitar", nil, "Off that guitar."),
            ("a person trips over the cactus pot", ["what they do: tripping", "the thing: cactus pot"], 5, "cactus", nil, "Off that cactus."),
            ("a person loses the shopping cart down a hill", ["what they do: chasing a shopping cart", "the thing: shopping cart"], 5, "shopping cart", nil, "Off that shopping cart."),
            ("a person burns the toast", ["what they do: burning toast", "the thing: toaster"], 5, "toaster", nil, "Off that whole toaster.")]
        case .capHook: list = [
            ("a person lines up a putt on a mini golf course", ["what they do: putting", "the thing: golf ball", "the place: a mini golf course", "the hour: 8 pm"], 7, nil, nil, "8 pm. one shot at the windmill hole"),
            ("a person carries a tall stack of pancakes to a table", ["what they do: carrying pancakes", "the thing: pancakes", "the day: Sunday", "the hour: 10 am"], 7, nil, nil, "sunday 10 am. big plans for the pancakes"),
            ("a person kneels by a kite on a beach", ["what they do: setting up a kite", "the thing: kite", "the place: a beach"], 7, nil, nil, "about to get the kite up"),
            ("three people stand around a grill", ["what they do: grilling", "the thing: grill", "people in it: 3", "the hour: 6 pm"], 7, nil, nil, "three people and one grill"),
            ("a person holds a bowling ball at the line", ["what they do: bowling", "the thing: bowling ball", "the place: a bowling alley"], 7, nil, nil, "going for the whole bowling alley")]
        case .capSetup: list = [
            ("a person stacks cups into a tower", ["what they do: stacking cups", "the thing: cups"], 6, nil, nil, "the tower was fine so far"),
            ("a person waits for a toaster", ["what they do: waiting for toast", "the thing: toaster"], 6, nil, nil, "the toaster was fine before this"),
            ("a kite lifts off a beach", ["what they do: flying a kite", "the thing: kite"], 6, nil, nil, "it was going well"),
            ("a person picks up a bowling ball", ["what they do: picking up a bowling ball", "the thing: bowling ball"], 6, nil, nil, "warming up on the bowling ball"),
            ("a person looks at a map", ["the thing: map"], 6, nil, nil, "none")]
        case .capOdd: list = [
            ("a dog sleeps on a pile of towels", ["the thing: towels", "a sound: snoring"], 5, nil, nil, "snoring somewhere"),
            ("a sign in a cafe window", ["words in the picture: \"no laptops after 5\""], 5, nil, nil, "\"no laptops after 5\" it says"),
            ("a person carries a box down stairs", ["what they do: carrying a box", "someone says: \"why is it so heavy\""], 5, nil, nil, "someone says \"why is it so heavy\""),
            ("two people wait at a crosswalk", ["people in it: 2", "also there: umbrella"], 5, nil, nil, "and an umbrella for some reason"),
            ("a cup of tea on a table", ["the thing: tea"], 5, nil, nil, "none")]
        case .other: list = []
        }
        return list.map { (user(shot: $0.shot, facts: $0.facts, kind: kind, cap: $0.cap, joke: $0.joke, opener: $0.opener), $0.line) }
    }
}
