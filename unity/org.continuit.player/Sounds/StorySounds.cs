using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Audio;

namespace Continuit
{
    /// <summary>
    /// Plays the music and sounds of a story. Give it the story's file, and call
    /// <see cref="Follow"/> with each playthrough. It finds the sounds by itself, in the folder that
    /// Continuit puts beside that file.
    /// </summary>
    [AddComponentMenu("Continuit/Story Sounds")]
    public sealed class StorySounds : MonoBehaviour
    {
        /// <summary>How loud music is while a line has a sound of its own.</summary>
        const float Under = 0.35f;
        /// <summary>In seconds. Music never starts or stops all at once.</summary>
        const float FadeTime = 0.8f;

        [Tooltip("A story exported from Continuit.")]
        [SerializeField] TextAsset story;
        [Tooltip("Where music goes, for a volume of its own. It can be empty.")]
        [SerializeField] AudioMixerGroup musicOutput;
        [Tooltip("Where the sounds of lines go, for a volume of their own. It can be empty.")]
        [SerializeField] AudioMixerGroup lineOutput;

        // What is in the folder. Unity only puts sounds in a build that something refers to.
        [SerializeField, HideInInspector] string[] files = Array.Empty<string>();
        [SerializeField, HideInInspector] AudioClip[] clips = Array.Empty<AudioClip>();

        readonly List<AudioSource> leaving = new List<AudioSource>();
        Playthrough play;
        AudioSource music, line;
        string playing;
        int moves;

        /// <summary>The story's file, so that it only has to be set once.</summary>
        public TextAsset StoryFile => story;

        /// <summary>Plays what is heard in a playthrough from now on, or nothing without one.</summary>
        public void Follow(Playthrough next)
        {
            if (play != null) play.Changed -= Hear;
            play = next;
            moves = -1;
            if (play != null) play.Changed += Hear;
            Hear();
        }

        void Hear()
        {
            if (line == null) line = AddSource(lineOutput);
            if (play?.Music != playing) ChangeMusic(play?.Music);
            // The game can change something while a line is shown, which is then not a new one.
            if (play != null && play.Moves == moves) return;
            moves = play?.Moves ?? -1;
            line.Stop();
            line.clip = Find((play?.Now as Line)?.Sound);
            if (line.clip != null) line.Play();
        }

        void ChangeMusic(string file)
        {
            playing = file;
            if (music != null) leaving.Add(music);
            music = null;
            var clip = Find(file);
            if (clip == null) return;
            music = AddSource(musicOutput);
            music.clip = clip;
            music.loop = true;
            music.volume = 0;
            music.Play();
        }

        void Update()
        {
            // Music goes on while the game is paused with Time.timeScale.
            var step = Time.unscaledDeltaTime / FadeTime;
            if (music != null)
                music.volume = Mathf.MoveTowards(music.volume, line.isPlaying ? Under : 1, step);
            for (var i = leaving.Count - 1; i >= 0; i--)
            {
                leaving[i].volume = Mathf.MoveTowards(leaving[i].volume, 0, step);
                if (leaving[i].volume > 0) continue;
                Destroy(leaving[i]);
                leaving.RemoveAt(i);
            }
        }

        void OnDestroy()
        {
            if (play != null) play.Changed -= Hear;
        }

        AudioSource AddSource(AudioMixerGroup output)
        {
            var source = gameObject.AddComponent<AudioSource>();
            source.playOnAwake = false;
            source.outputAudioMixerGroup = output;
            return source;
        }

        AudioClip Find(string file)
        {
            if (file == null) return null;
            var index = Array.IndexOf(files, file);
            if (index >= 0 && clips[index] != null) return clips[index];
            Debug.LogError($"{file} is not in the sounds of this story. Export it again from Continuit.", this);
            return null;
        }

#if UNITY_EDITOR
        void Awake() => Collect();

        // Also happens when a scene goes into a build.
        void OnValidate() => Collect();

        void Collect()
        {
            var path = UnityEditor.AssetDatabase.GetAssetPath(story);
            // A build has no assets to look for, only what was found before.
            if (string.IsNullOrEmpty(path)) return;
            var folder = path.Substring(0, path.Length - System.IO.Path.GetExtension(path).Length) + " sounds";
            var names = new List<string>();
            var found = new List<AudioClip>();
            if (UnityEditor.AssetDatabase.IsValidFolder(folder))
                foreach (var id in UnityEditor.AssetDatabase.FindAssets("t:AudioClip", new[] { folder }))
                {
                    var file = UnityEditor.AssetDatabase.GUIDToAssetPath(id);
                    names.Add(System.IO.Path.GetFileName(file));
                    found.Add(UnityEditor.AssetDatabase.LoadAssetAtPath<AudioClip>(file));
                }
            files = names.ToArray();
            clips = found.ToArray();
        }
#endif
    }
}
