// Test-only offline speech fixture. Never called by the production narration API.
using System;
using System.IO;
using System.Speech.Synthesis;
using System.Text;
using System.Web.Script.Serialization;

public static class OfflineNarrationFixture
{
    private const string Voice = "Microsoft David Desktop";
    private static bool Available()
    {
        using (var synthesizer = new SpeechSynthesizer())
            foreach (var installed in synthesizer.GetInstalledVoices())
                if (installed.Enabled && installed.VoiceInfo.Name == Voice) return true;
        return false;
    }
    private static string Within(string root, string file)
    {
        string value = Path.GetFullPath(file);
        if (!value.StartsWith(root + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
            throw new ArgumentException("Disposable fixture files must remain inside their unique temporary root.");
        return value;
    }
    public static int Main(string[] args)
    {
        Console.OutputEncoding = new UTF8Encoding(false);
        var json = new JavaScriptSerializer();
        try
        {
            if (args.Length == 1 && args[0] == "--capabilities")
            {
                Console.WriteLine(json.Serialize(new { ok = true, available = Available(), voice = Voice, fixtureOnly = true, localOnly = true }));
                return 0;
            }
            if (args.Length != 6 || args[0] != "--root" || args[2] != "--text" || args[4] != "--output")
                throw new ArgumentException("Use --root <temporary-fixture-root> --text <fixture.txt> --output <fixture.wav>.");
            string root = Path.GetFullPath(args[1]).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
            string temp = Path.GetFullPath(Path.GetTempPath()).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar) + Path.DirectorySeparatorChar;
            if (!root.StartsWith(temp, StringComparison.OrdinalIgnoreCase) || !new DirectoryInfo(root).Name.StartsWith("mind-decode-speech-", StringComparison.Ordinal) || !Directory.Exists(root))
                throw new ArgumentException("Narrator accepts only an existing mind-decode-speech-* root under the operating-system temporary directory.");
            string textFile = Within(root, args[3]), output = Within(root, args[5]);
            if (!String.Equals(Path.GetExtension(textFile), ".txt", StringComparison.OrdinalIgnoreCase) || !String.Equals(Path.GetExtension(output), ".wav", StringComparison.OrdinalIgnoreCase))
                throw new ArgumentException("Only a disposable text source and new WAV output are allowed.");
            string cursor = root;
            while (!String.IsNullOrEmpty(cursor))
            {
                if ((File.GetAttributes(cursor) & FileAttributes.ReparsePoint) != 0) throw new ArgumentException("Fixture root cannot traverse a reparse point.");
                cursor = Path.GetDirectoryName(cursor);
            }
            var source = new FileInfo(textFile);
            if (!source.Exists || source.Length > 20 * 1024 * 1024) throw new ArgumentException("Fixture text is missing or exceeds the technical request limit.");
            if ((File.GetAttributes(textFile) & FileAttributes.ReparsePoint) != 0) throw new ArgumentException("Fixture source cannot redirect to another file.");
            string text = File.ReadAllText(textFile, Encoding.UTF8);
            if (String.IsNullOrWhiteSpace(text)) throw new ArgumentException("Actual fixture words are required.");
            if (!Available()) throw new InvalidOperationException("The installed Microsoft David Desktop fixture voice is unavailable.");
            // CreateNew preserves any pre-existing file. This stream never plays audio.
            using (var wave = new FileStream(output, FileMode.CreateNew, FileAccess.Write, FileShare.None))
            using (var synthesizer = new SpeechSynthesizer())
            {
                synthesizer.SelectVoice(Voice);
                synthesizer.SetOutputToWaveStream(wave);
                synthesizer.Speak(text);
                synthesizer.SetOutputToNull();
            }
            Console.WriteLine(json.Serialize(new { ok = true, voice = Voice, fixtureOnly = true, localOnly = true, sourceCharacters = text.Length }));
            return 0;
        }
        catch (Exception error)
        {
            Console.WriteLine(json.Serialize(new { ok = false, fixtureOnly = true, reason = error.GetType().Name + ": " + error.Message }));
            return 1;
        }
    }
}
