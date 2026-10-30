// Local-only adapter for the installed Windows recognizer. No microphone, network,
// model download, TTS, production mutation or inferred word-count timestamps.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Speech.Recognition;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;

public sealed class AlignmentPhrase
{
    public string id { get; set; }
    public string text { get; set; }
}
public sealed class AlignmentInput
{
    public string audioPath { get; set; }
    public string allowedAudioRoot { get; set; }
    public string culture { get; set; }
    public AlignmentPhrase[] phrases { get; set; }
    public int deadlineSeconds { get; set; }
}

public static class WindowsSpeechAlign
{
    private static JavaScriptSerializer Json()
    {
        return new JavaScriptSerializer { MaxJsonLength = 20 * 1024 * 1024, RecursionLimit = 64 };
    }
    private static Dictionary<string, object> Item(params object[] fields)
    {
        var result = new Dictionary<string, object>();
        for (int i = 0; i < fields.Length; i += 2) result.Add((string)fields[i], fields[i + 1]);
        return result;
    }
    private static RecognizerInfo Engine(string language)
    {
        if (language != "en-US") throw new ArgumentException("Only the inspected en-US recognition language is supported by this adapter.");
        foreach (var info in SpeechRecognitionEngine.InstalledRecognizers())
            if (info.Culture.Name == language) return info;
        return null;
    }
    private static object Capabilities()
    {
        var engines = new List<object>();
        foreach (var info in SpeechRecognitionEngine.InstalledRecognizers())
            engines.Add(Item("id", info.Id, "culture", info.Culture.Name, "description", info.Description));
        return Item("ok", true, "available", Engine("en-US") != null, "method", "windows_speech_script_grammar", "engines", engines, "localOnly", true, "downloadBytes", 0);
    }
    private static string AudioFile(AlignmentInput input)
    {
        if (String.IsNullOrWhiteSpace(input.allowedAudioRoot) || String.IsNullOrWhiteSpace(input.audioPath))
            throw new ArgumentException("A controlled local audio root and decoded WAV are required.");
        string root = Path.GetFullPath(input.allowedAudioRoot).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar) + Path.DirectorySeparatorChar;
        string file = Path.GetFullPath(input.audioPath);
        if (!file.StartsWith(root, StringComparison.OrdinalIgnoreCase) || !String.Equals(Path.GetExtension(file), ".wav", StringComparison.OrdinalIgnoreCase) || !File.Exists(file))
            throw new ArgumentException("Decoded WAV must exist within the controlled local audio root.");
        // Node resolves real paths before creating the controlled manifest. The helper
        // rejects reparse points too, so its WAV input cannot redirect elsewhere.
        string cursor = file;
        while (!String.IsNullOrEmpty(cursor))
        {
            if ((File.GetAttributes(cursor) & FileAttributes.ReparsePoint) != 0)
                throw new ArgumentException("Alignment input cannot traverse a reparse point.");
            cursor = Path.GetDirectoryName(cursor);
        }
        return file;
    }
    private static object Align(AlignmentInput input)
    {
        string language = String.IsNullOrWhiteSpace(input.culture) ? "en-US" : input.culture;
        var info = Engine(language);
        if (info == null) throw new InvalidOperationException("No installed en-US Windows speech recognizer is available.");
        string audio = AudioFile(input);
        if (input.phrases == null || input.phrases.Length == 0) throw new ArgumentException("Exact approved spoken phrases are required.");
        int deadline = input.deadlineSeconds > 0 ? input.deadlineSeconds : 120;
        if (deadline > 3600) throw new ArgumentException("Recognition exceeds the one-hour technical process deadline.");
        var results = new List<Dictionary<string, object>>();
        var rejected = new List<object>();
        var errors = new List<string>();
        bool completed = false, streamEnded = false, timedOut = false;
        using (var recognizer = new SpeechRecognitionEngine(info))
        using (var finished = new ManualResetEventSlim(false))
        {
            var alternatives = new Choices();
            var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (var phrase in input.phrases)
            {
                string text = Regex.Replace(phrase == null ? "" : phrase.text ?? "", @"\s+", " ").Trim();
                if (text.Length == 0) throw new ArgumentException("An approved spoken phrase is empty.");
                if (seen.Add(text)) alternatives.Add(text);
            }
            var builder = new GrammarBuilder { Culture = CultureInfo.GetCultureInfo(language) };
            builder.Append(alternatives);
            var grammar = new Grammar(builder) { Name = "exact_approved_script_phrases" };
            recognizer.LoadGrammar(grammar);
            recognizer.SetInputToWaveFile(audio);
            recognizer.InitialSilenceTimeout = TimeSpan.FromSeconds(10);
            recognizer.BabbleTimeout = TimeSpan.FromSeconds(20);
            recognizer.EndSilenceTimeout = TimeSpan.FromMilliseconds(120);
            recognizer.EndSilenceTimeoutAmbiguous = TimeSpan.FromMilliseconds(250);
            recognizer.SpeechRecognized += delegate(object sender, SpeechRecognizedEventArgs args)
            {
                try
                {
                    RecognitionResult phrase = args.Result;
                    if (phrase == null || phrase.Audio == null) throw new InvalidOperationException("Recognizer did not retain actual phrase audio.");
                    double origin = phrase.Audio.AudioPosition.TotalSeconds;
                    var words = new List<object>();
                    foreach (RecognizedWordUnit word in phrase.Words)
                    {
                        RecognizedAudio fragment = phrase.GetAudioForWordRange(word, word);
                        double start = origin + fragment.AudioPosition.TotalSeconds;
                        words.Add(Item("text", word.Text, "lexicalForm", word.LexicalForm, "start", start, "end", start + fragment.Duration.TotalSeconds, "confidence", (double)word.Confidence));
                    }
                    lock (results) results.Add(Item("phraseText", phrase.Text, "grammarName", phrase.Grammar.Name, "start", origin, "end", origin + phrase.Audio.Duration.TotalSeconds, "confidence", (double)phrase.Confidence, "words", words));
                }
                catch (Exception error) { lock (errors) errors.Add(error.GetType().Name + ": " + error.Message); }
            };
            recognizer.SpeechRecognitionRejected += delegate(object sender, SpeechRecognitionRejectedEventArgs args)
            {
                var phrase = args.Result;
                lock (rejected) rejected.Add(Item("start", phrase != null && phrase.Audio != null ? (object)phrase.Audio.AudioPosition.TotalSeconds : null,
                    "end", phrase != null && phrase.Audio != null ? (object)(phrase.Audio.AudioPosition + phrase.Audio.Duration).TotalSeconds : null,
                    "reason", "Speech could not be matched confidently to an approved phrase."));
            };
            recognizer.RecognizeCompleted += delegate(object sender, RecognizeCompletedEventArgs args)
            {
                completed = true; streamEnded = args.InputStreamEnded;
                if (args.Error != null) lock (errors) errors.Add(args.Error.GetType().Name + ": " + args.Error.Message);
                finished.Set();
            };
            recognizer.RecognizeAsync(RecognizeMode.Multiple);
            if (!finished.Wait(TimeSpan.FromSeconds(deadline)))
            {
                timedOut = true;
                recognizer.RecognizeAsyncCancel();
                finished.Wait(TimeSpan.FromSeconds(2));
            }
        }
        results.Sort(delegate(Dictionary<string, object> left, Dictionary<string, object> right) { return ((double)left["start"]).CompareTo((double)right["start"]); });
        return Item("ok", completed && streamEnded && !timedOut && errors.Count == 0, "engineId", info.Id, "culture", language,
            "method", "windows_speech_script_grammar", "audioPositionSource", "recognition_phrase_origin_plus_recognized_word_audio_fragment",
            "completed", completed, "inputStreamEnded", streamEnded, "timedOut", timedOut, "results", results, "rejected", rejected, "errors", errors,
            "confidenceMeaning", "Recognizer-relative comparison score; not a calibrated probability or creator approval.");
    }
    public static int Main(string[] args)
    {
        Console.OutputEncoding = new UTF8Encoding(false);
        try
        {
            object result;
            if (args.Length == 1 && args[0] == "--capabilities") result = Capabilities();
            else if (args.Length == 2 && args[0] == "--input")
            {
                var file = new FileInfo(Path.GetFullPath(args[1]));
                if (!file.Exists || file.Length > 20 * 1024 * 1024) throw new ArgumentException("Controlled alignment manifest is missing or exceeds the technical request limit.");
                result = Align(Json().Deserialize<AlignmentInput>(File.ReadAllText(file.FullName, Encoding.UTF8)));
            }
            else throw new ArgumentException("Use --capabilities or --input with the controlled manifest file.");
            Console.WriteLine(Json().Serialize(result));
            return 0;
        }
        catch (Exception error)
        {
            Console.WriteLine(Json().Serialize(Item("ok", false, "code", "WINDOWS_ALIGNMENT_UNAVAILABLE", "reason", error.GetType().Name + ": " + error.Message)));
            return 1;
        }
    }
}
