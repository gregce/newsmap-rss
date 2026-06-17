import { useContext, useEffect, useRef, useState } from 'react';
import { getNews } from '../sources/GoogleNewsRSS.js';
import { getFeed } from '../sources/CustomRSS.js';
import { ucfirst } from '../util.js';
import { SearchContext } from '../SearchContext.js';
import { isSearchMatching } from '../isSearchMatching.js';

/**
 * @typedef {import('./Edition.jsx').Category} Category
 * @typedef {import('./Edition.jsx').Article} Article
 */

/**
 * @param {string[]} categories
 * @param {number} refreshTime
 * @param {string} edition
 * @param {number} itemsPerCategory
 * @param {"time"|"sourceCount"|"sources"|"position"} weightMode
 * @param {{ id: string, name: string, feeds: { id: string, name: string, url: string, colour?: string }[] }?} [board]
 *        When supplied, categories are loaded as custom feeds from this board
 *        instead of from Google News.
 * @param {string} [proxyBase] optional custom proxy base for custom feeds
 */
export function useCategoryItems(categories, refreshTime, edition, itemsPerCategory, weightMode = "time", board = null, proxyBase = undefined) {

    const [categoryData, setCategoryData] = useState(/** @type {{ [id: string]: Category }} */({}));
    const loaderRef = useRef(/** @type {((cancellable: { current: boolean; }) => void)?} */(null));

    // Rebind function with current props
    loaderRef.current = (cancellable) => loadStaleCategories(cancellable);

    /**
     * @param {{ current: boolean; }} [cancellable]
     */
    async function loadStaleCategories(cancellable) {
        const now = Date.now();

        const todoList = categories.filter(id => {
            const cat = categoryData[id];
            if (!cat) return true;
            return (cat.loadedAt + refreshTime) < now;
        });

        if (todoList.length === 0) {
            return;
        }

        // @ts-ignore
        if (import.meta.env.DEV) {
            console.log(`Loading: ${todoList.join()}`);
        }

        // Per-feed/per-category fetch. Use allSettled so a single broken or
        // unreachable feed shows an error but does not block the others or
        // crash the board.
        const fetchOne = (category) => board
            ? getFeed({ feed: board.feeds.find(f => f.id === category), proxyBase })
            : getNews({ category, edition });

        const settled = await Promise.allSettled(
            todoList.map(category => fetchOne(category).then(data => {
                const { articles, title } = data;
                const key = `${edition}_${category}`;

                return {
                    id: category,
                    key,
                    name: title,
                    articles,
                    loadedAt: now,
                    error: null,
                };
            }))
        );

        const loadedCategories = [];
        settled.forEach((result, i) => {
            const category = todoList[i];
            if (result.status === "fulfilled") {
                loadedCategories.push(result.value);
            } else {
                console.error(`Failed to load "${category}":`, result.reason);
                const feed = board && board.feeds.find(f => f.id === category);
                const name = feed ? feed.name : ucfirst(category);
                const error = (result.reason && result.reason.message) || String(result.reason);
                // Record a loaded category so the board keeps working and
                // surface the failure as a visible article instead of retrying
                // forever or silently disappearing from the treemap.
                loadedCategories.push({
                    id: category,
                    key: `${edition}_${category}`,
                    name,
                    articles: [{
                        id: `${category}:load-error`,
                        title: `Could not load ${name}`,
                        url: "",
                        publishedAt: new Date(now - 10 * 60 * 1000).toISOString(),
                        sources: [{
                            id: "feed-error",
                            name: "Feed error",
                            title: `Could not load ${name}: ${error}`,
                            url: "",
                        }],
                        imageURL: "",
                        error: true,
                    }],
                    loadedAt: now,
                    error,
                });
            }
        });

        if (!cancellable || cancellable.current) {
            setCategoryData(categoryData => {
                const newCategoryData = { ...categoryData };
                for (const cat of loadedCategories) {
                    newCategoryData[cat.id] = cat;
                }
                return newCategoryData;
            });
        }
    }

    useEffect(() => {
        if (loaderRef.current) {
            let cancellable = { current: true };

            loaderRef.current(cancellable);

            return () => { cancellable.current = false; };
        }
    }, [edition, categories.join(",")]);

    useEffect(() => {
        let cancellable = { current: true };

        // Every 10 seconds check for stale categories with current function
        const id = setInterval(() => {
            if (loaderRef.current) {
                loaderRef.current(cancellable);
            }
        }, 10 * 1000);

        return () => { clearInterval(id); cancellable.current = false; };
    }, []);

    /** @type {Category[]} */
    const loadedCategories = categories.map(categoryID =>
        categoryData[categoryID] ||
        // Dummy category while it loads
        {
            id: categoryID,
            key: `${edition}_${categoryID}`,
            name: ucfirst(categoryID),
            articles: [],
            loadedAt: 0,

        }
    );

    const now = Date.now();

    /**
     * @type {{ [type: string]: (article: Article, index: number) => number }}
     */
    const weightingFns = {
        "time": a => 1 / (now - +new Date(a.publishedAt)),
        "sourceCount": a => a.sources.length,
        "sources": (a, i) => a.sources.length / (i + 1),
        "position": (_, i) => 1 / (i + 1),
    };

    const weight = weightingFns[weightMode] || weightingFns["time"];

    const searchValue = useContext(SearchContext);

    let items = loadedCategories.map(c => {
        let articles = c.articles.map((a, i) => ({ ...a, weight: weight(a, i), category: c.id }));

        if (searchValue.mode === "filter") {
            articles = articles.filter(item => isSearchMatching(searchValue, item));
        }

        articles.sort((a, b) => b.weight - a.weight);

        if (articles.length > itemsPerCategory) {
            articles.length = itemsPerCategory;
        }

        // Custom-board feeds publish at very different rates, so raw time-weights
        // let a high-frequency feed (e.g. BBC) swamp the treemap while a slower
        // one (e.g. a personal blog) becomes a sliver — even with equal item
        // counts. Normalize each feed's weights to sum to its item count so feeds
        // get comparable area, while recency still sizes headlines *within* the
        // feed. Google News editions keep their original cross-category sizing.
        if (board && articles.length > 0) {
            const sum = articles.reduce((t, a) => t + (Number.isFinite(a.weight) ? a.weight : 0), 0);
            const scale = sum > 0 ? articles.length / sum : 1;
            articles = articles.map(a => ({ ...a, weight: (Number.isFinite(a.weight) ? a.weight : 0) * scale }));
        }

        return {
            ...c,
            articles,
            weight: articles.reduce((t, a) => t + a.weight, 0),
        };
    });

    // Reserve dummy space for loading categories
    const loadedItems = items.filter(it => it.loadedAt);
    if (loadedItems.length > 0 && loadedItems.length < items.length) {
        const averageWeight = loadedItems.reduce((sum, it) => sum + it.weight, 0) / loadedItems.length;
        for (const item of items) {
            if (item.loadedAt == 0 && item.weight === 0) item.weight = averageWeight;
        }
    }

    items.sort((a, b) => b.weight - a.weight);

    return items;
}
