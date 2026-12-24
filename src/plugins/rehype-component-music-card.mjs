/// <reference types="mdast" />
import { h } from "hastscript";

const SONG_ID_PATTERN = /^\d+$/;

/**
 * Creates a NetEase Music Card.
 *
 * @param {Object} properties - The properties of the component.
 * @param {string} properties.id - The NetEase Music song ID.
 * @param {import('mdast').RootContent[]} children - The children elements of the component.
 * @returns {import('mdast').Parent} The created NetEase Music Card component.
 */
export function MusicCardComponent(properties, children) {
    if (Array.isArray(children) && children.length !== 0)
        return h("div", { class: "hidden" }, [
            'Invalid directive. ("music" directive must be leaf type "::music{id="songId"}")',
        ]);

    if (!properties.id || !SONG_ID_PATTERN.test(String(properties.id)))
        return h(
            "div",
            { class: "hidden" },
            'Invalid song id. ("id" attribute must be a numeric song id)',
        );

    const songId = String(properties.id);
    return h(
        "a",
        {
            class: "card-music fetch-waiting no-styling",
            "data-song-id": songId,
            href: `https://music.163.com/song?id=${songId}`,
            target: "_blank",
            rel: "noopener noreferrer",
        },
        [
            h("div", { class: "music-card" }, [
                h("div", { class: "music-cover-wrapper" }, [
                    h("div", { class: "music-cover" }),
                ]),
                h("div", { class: "music-info" }, [
                    h("div", { class: "music-header" }, [
                        h("div", { class: "music-title" }, "网易云音乐"),
                        h("div", { class: "music-artist" }, "点击前往网易云收听"),
                    ]),
                ]),
            ]),
        ],
    );
}
