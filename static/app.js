// Global State
let rawEntries = [];
let allUpdates = [];
let filteredUpdates = [];
let selectedUpdate = null;
let activeCategory = 'all';
let searchQuery = '';

// DOM Elements
const refreshBtn = document.getElementById('refresh-btn');
const refreshIcon = document.getElementById('refresh-icon');
const searchInput = document.getElementById('search-input');
const feedLoader = document.getElementById('feed-loader');
const notesList = document.getElementById('notes-list');
const emptyState = document.getElementById('empty-state');
const statusBar = document.getElementById('status-bar');
const statusText = document.getElementById('status-text');

// Category Filters
const filterAllBtn = document.getElementById('filter-all');
const filterFeatureBtn = document.getElementById('filter-feature');
const filterAnnouncementBtn = document.getElementById('filter-announcement');
const filterIssueBtn = document.getElementById('filter-issue');
const filterChangeBtn = document.getElementById('filter-change');
const filterButtons = document.querySelectorAll('.filter-btn');

const countAll = document.getElementById('count-all');
const countFeature = document.getElementById('count-feature');
const countAnnouncement = document.getElementById('count-announcement');
const countIssue = document.getElementById('count-issue');
const countChange = document.getElementById('count-change');

// Composer Elements
const composerSidebar = document.getElementById('tweet-composer-sidebar');
const closeComposerBtn = document.getElementById('close-composer');
const composerEmptyState = document.getElementById('composer-empty-state');
const composerContent = document.getElementById('composer-content');
const previewCategoryBadge = document.getElementById('preview-category-badge');
const previewDate = document.getElementById('preview-date');
const previewSourceText = document.getElementById('preview-source-text');
const tweetTextarea = document.getElementById('tweet-textarea');
const charCountSpan = document.getElementById('char-count');
const charProgressCircle = document.getElementById('char-progress');
const resetTweetBtn = document.getElementById('reset-tweet-btn');
const tweetBtn = document.getElementById('tweet-btn');

// Progress Ring Configuration
const progressRingRadius = 10;
const progressRingCircumference = 2 * Math.PI * progressRingRadius;
if (charProgressCircle) {
    charProgressCircle.style.strokeDasharray = `${progressRingCircumference} ${progressRingCircumference}`;
    charProgressCircle.style.strokeDashoffset = progressRingCircumference;
}

/* 1. Feed Fetching & Processing */

async function loadReleaseNotes(isRefresh = false) {
    showLoader(true);
    showStatus('Fetching latest release notes...', 'loading');
    
    if (isRefresh && refreshIcon) {
        refreshIcon.classList.add('spin');
    }
    
    try {
        const response = await fetch('/api/release-notes');
        if (!response.ok) {
            throw new Error(`Server returned HTTP ${response.status}`);
        }
        
        const data = await response.json();
        if (data.success) {
            rawEntries = data.entries;
            processEntries(rawEntries);
            renderFeed();
            updateStatsAndCounts();
            showStatus('Release notes updated successfully!', 'success');
        } else {
            throw new Error(data.error || 'Unknown server error');
        }
    } catch (error) {
        console.error('Error fetching release notes:', error);
        showStatus(`Failed to load release notes: ${error.message}`, 'error');
        if (allUpdates.length === 0) {
            showEmptyState(true);
        }
    } finally {
        showLoader(false);
        if (refreshIcon) {
            refreshIcon.classList.remove('spin');
        }
    }
}

// Convert HTML Content of entries into a flat array of structured updates
function processEntries(entries) {
    const parser = new DOMParser();
    allUpdates = [];
    
    entries.forEach((entry, entryIdx) => {
        const dateStr = entry.title; // e.g., "June 17, 2026"
        const contentHtml = entry.content;
        const doc = parser.parseFromString(contentHtml, 'text/html');
        
        let currentCategory = 'General';
        const children = Array.from(doc.body.children);
        let currentGroup = [];
        
        children.forEach((el, childIdx) => {
            if (el.tagName === 'H3') {
                // If we hit a new heading, push the previous group if any
                if (currentGroup.length > 0) {
                    addUpdatesFromGroup(currentGroup, currentCategory, dateStr, entryIdx, childIdx);
                    currentGroup = [];
                }
                currentCategory = el.textContent.trim();
            } else {
                currentGroup.push(el);
            }
        });
        
        // Add final group
        if (currentGroup.length > 0) {
            addUpdatesFromGroup(currentGroup, currentCategory, dateStr, entryIdx, 999);
        }
        
        // Fallback: If nothing was parsed but we have raw text, treat it as general
        if (allUpdates.filter(u => u.entryIdx === entryIdx).length === 0 && doc.body.textContent.trim()) {
            allUpdates.push({
                id: `up-${entryIdx}-fallback`,
                entryIdx: entryIdx,
                date: dateStr,
                category: 'General',
                categoryKey: 'general',
                html: doc.body.innerHTML,
                text: doc.body.textContent.trim(),
                rawEntry: entry
            });
        }
    });
}

function addUpdatesFromGroup(elements, category, dateStr, entryIdx, groupIdx) {
    const categoryKey = mapCategoryKey(category);
    
    elements.forEach((el, elIdx) => {
        const id = `up-${entryIdx}-${groupIdx}-${elIdx}`;
        
        if (el.tagName === 'UL' || el.tagName === 'OL') {
            const listItems = el.querySelectorAll('li');
            listItems.forEach((li, liIdx) => {
                allUpdates.push({
                    id: `${id}-li-${liIdx}`,
                    entryIdx: entryIdx,
                    date: dateStr,
                    category: category,
                    categoryKey: categoryKey,
                    html: `<ul><li>${li.innerHTML}</li></ul>`,
                    text: li.textContent.trim(),
                    rawEntry: rawEntries[entryIdx]
                });
            });
        } else if (el.tagName === 'P' && el.textContent.trim()) {
            allUpdates.push({
                id: id,
                entryIdx: entryIdx,
                date: dateStr,
                category: category,
                categoryKey: categoryKey,
                html: el.outerHTML,
                text: el.textContent.trim(),
                rawEntry: rawEntries[entryIdx]
            });
        } else if (el.textContent.trim()) {
            allUpdates.push({
                id: id,
                entryIdx: entryIdx,
                date: dateStr,
                category: category,
                categoryKey: categoryKey,
                html: el.outerHTML,
                text: el.textContent.trim(),
                rawEntry: rawEntries[entryIdx]
            });
        }
    });
}

function mapCategoryKey(cat) {
    const c = cat.toLowerCase();
    if (c.includes('feature')) return 'feature';
    if (c.includes('announcement')) return 'announcement';
    if (c.includes('issue') || c.includes('fix') || c.includes('bug')) return 'issue';
    if (c.includes('change') || c.includes('deprecat') || c.includes('remov')) return 'change';
    return 'general';
}

/* 2. UI Rendering */

function renderFeed() {
    notesList.innerHTML = '';
    
    // Apply search and category filter
    filteredUpdates = allUpdates.filter(update => {
        const matchCategory = activeCategory === 'all' || update.categoryKey === activeCategory;
        const matchSearch = searchQuery === '' || 
            update.text.toLowerCase().includes(searchQuery) ||
            update.category.toLowerCase().includes(searchQuery) ||
            update.date.toLowerCase().includes(searchQuery);
            
        return matchCategory && matchSearch;
    });
    
    if (filteredUpdates.length === 0) {
        showEmptyState(true);
        return;
    }
    
    showEmptyState(false);
    
    // Group filtered updates by Date for cleaner chronological view
    const updatesByDate = {};
    filteredUpdates.forEach(update => {
        if (!updatesByDate[update.date]) {
            updatesByDate[update.date] = [];
        }
        updatesByDate[update.date].push(update);
    });
    
    // Render groups
    Object.keys(updatesByDate).forEach(dateStr => {
        const dateGroup = updatesByDate[dateStr];
        const firstUpdate = dateGroup[0];
        
        const groupCard = document.createElement('div');
        groupCard.className = 'release-group-card';
        groupCard.setAttribute('data-date', dateStr);
        
        const header = document.createElement('div');
        header.className = 'release-card-header';
        
        const dateTitle = document.createElement('h2');
        dateTitle.className = 'release-date';
        dateTitle.textContent = dateStr;
        
        const meta = document.createElement('span');
        meta.className = 'release-meta';
        meta.textContent = `${dateGroup.length} update${dateGroup.length > 1 ? 's' : ''}`;
        
        header.appendChild(dateTitle);
        header.appendChild(meta);
        groupCard.appendChild(header);
        
        const body = document.createElement('div');
        body.className = 'release-card-body';
        
        dateGroup.forEach(update => {
            const item = document.createElement('div');
            item.className = 'update-item';
            if (selectedUpdate && selectedUpdate.id === update.id) {
                item.classList.add('selected');
            }
            item.setAttribute('data-id', update.id);
            item.setAttribute('data-cat', update.categoryKey);
            
            const itemHeader = document.createElement('div');
            itemHeader.className = 'update-item-header';
            
            const badge = document.createElement('span');
            badge.className = 'category-badge';
            badge.textContent = update.category;
            
            const tweetAction = document.createElement('span');
            tweetAction.className = 'tweet-action-overlay';
            tweetAction.innerHTML = '<i class="fa-brands fa-x-twitter"></i> Tweet this';
            
            itemHeader.appendChild(badge);
            itemHeader.appendChild(tweetAction);
            item.appendChild(itemHeader);
            
            const textContainer = document.createElement('div');
            textContainer.className = 'update-text';
            textContainer.innerHTML = update.html;
            
            // Prevent links in note from triggering selection
            const links = textContainer.querySelectorAll('a');
            links.forEach(l => {
                l.addEventListener('click', (e) => e.stopPropagation());
            });
            
            item.appendChild(textContainer);
            
            // Selection event click listener
            item.addEventListener('click', () => selectUpdateItem(update));
            
            body.appendChild(item);
        });
        
        groupCard.appendChild(body);
        notesList.appendChild(groupCard);
    });
}

function selectUpdateItem(update) {
    // Toggle/Set selection
    const prevSelected = document.querySelector('.update-item.selected');
    if (prevSelected) {
        prevSelected.classList.remove('selected');
    }
    
    selectedUpdate = update;
    
    const newSelected = document.querySelector(`.update-item[data-id="${update.id}"]`);
    if (newSelected) {
        newSelected.classList.add('selected');
    }
    
    // Open Composer Sidebar
    document.body.classList.add('composer-open');
    composerSidebar.classList.remove('hidden');
    composerEmptyState.classList.add('hidden');
    composerContent.classList.remove('hidden');
    
    // Set Composer details
    previewCategoryBadge.textContent = update.category;
    const cleanCat = update.categoryKey;
    const prevCont = document.querySelector('.selected-note-preview');
    if (prevCont) {
        prevCont.setAttribute('data-cat', cleanCat);
    }
    previewDate.textContent = update.date;
    previewSourceText.textContent = update.text;
    
    // Generate Default Tweet Text
    generateDefaultTweet(update);
}

function generateDefaultTweet(update) {
    // standard X tweet draft:
    // BigQuery Update (Date):
    // "Snippet text..."
    // #BigQuery #GoogleCloud
    let snippet = update.text;
    const docUrl = 'https://cloud.google.com/bigquery/docs/release-notes';
    
    // Truncate snippet to fit comfortably in X's 280 character limit
    // Template length: Date + "BigQuery Update [ ]: " + "\n\n" + "..." + "\n\n" + "Read more: " + docUrl + "\n#BigQuery #GoogleCloud"
    const templateFixedLen = `BigQuery Update [${update.date}]:\n\n""\n\nRead more: ${docUrl}\n#BigQuery #GoogleCloud`.length;
    const maxSnippetLen = 280 - templateFixedLen - 5; // buffer
    
    if (snippet.length > maxSnippetLen) {
        snippet = snippet.substring(0, maxSnippetLen) + '...';
    }
    
    const defaultText = `BigQuery Update [${update.date}]:\n\n"${snippet}"\n\nRead more: ${docUrl}\n#BigQuery #GoogleCloud`;
    tweetTextarea.value = defaultText;
    updateCharacterCount();
}

function updateCharacterCount() {
    const text = tweetTextarea.value;
    const remaining = 280 - text.length;
    
    charCountSpan.textContent = remaining;
    
    // Circle progress indicator
    const percent = Math.min(Math.max(text.length / 280, 0), 1);
    const strokeOffset = progressRingCircumference - (percent * progressRingCircumference);
    
    if (charProgressCircle) {
        charProgressCircle.style.strokeDashoffset = strokeOffset;
        
        // Color changes as limits approach
        if (remaining < 0) {
            charProgressCircle.style.stroke = '#f43f5e'; // Red
            charCountSpan.style.color = '#f43f5e';
            tweetBtn.disabled = true;
        } else if (remaining < 20) {
            charProgressCircle.style.stroke = '#f59e0b'; // Amber
            charCountSpan.style.color = '#f59e0b';
            tweetBtn.disabled = false;
        } else {
            charProgressCircle.style.stroke = '#8b5cf6'; // Violet
            charCountSpan.style.color = 'var(--text-secondary)';
            tweetBtn.disabled = false;
        }
    }
}

function updateStatsAndCounts() {
    // Count calculations
    let featureCount = 0;
    let announcementCount = 0;
    let issueCount = 0;
    let changeCount = 0;
    
    allUpdates.forEach(update => {
        if (update.categoryKey === 'feature') featureCount++;
        else if (update.categoryKey === 'announcement') announcementCount++;
        else if (update.categoryKey === 'issue') issueCount++;
        else if (update.categoryKey === 'change') changeCount++;
    });
    
    countAll.textContent = allUpdates.length;
    countFeature.textContent = featureCount;
    countAnnouncement.textContent = announcementCount;
    countIssue.textContent = issueCount;
    countChange.textContent = changeCount;
}

function closeComposer() {
    document.body.classList.remove('composer-open');
    composerSidebar.classList.add('hidden');
    
    // Deselect from feed
    selectedUpdate = null;
    const selectedItem = document.querySelector('.update-item.selected');
    if (selectedItem) {
        selectedItem.classList.remove('selected');
    }
}

function showLoader(show) {
    if (show) {
        feedLoader.classList.remove('hidden');
        notesList.classList.add('hidden');
    } else {
        feedLoader.classList.add('hidden');
        notesList.classList.remove('hidden');
    }
}

function showEmptyState(show) {
    if (show) {
        emptyState.classList.remove('hidden');
        notesList.classList.add('hidden');
    } else {
        emptyState.classList.add('hidden');
        notesList.classList.remove('hidden');
    }
}

function showStatus(message, type) {
    statusBar.classList.remove('hidden', 'loading', 'success', 'error');
    statusText.innerHTML = '';
    
    let iconClass = '';
    if (type === 'loading') {
        iconClass = 'fa-solid fa-spinner spin';
        statusBar.classList.add('loading');
    } else if (type === 'success') {
        iconClass = 'fa-solid fa-circle-check';
        statusBar.classList.add('success');
        
        // Auto hide success alerts after 4s
        setTimeout(() => {
            statusBar.classList.add('hidden');
        }, 4000);
    } else {
        iconClass = 'fa-solid fa-circle-exclamation';
        statusBar.classList.add('error');
    }
    
    statusText.innerHTML = `<i class="${iconClass}"></i> ${message}`;
}

/* 3. Event Listeners Setup */

refreshBtn.addEventListener('click', () => loadReleaseNotes(true));

searchInput.addEventListener('input', (e) => {
    searchQuery = e.target.value.toLowerCase().trim();
    renderFeed();
});

filterButtons.forEach(btn => {
    btn.addEventListener('click', () => {
        filterButtons.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        activeCategory = btn.getAttribute('data-category');
        renderFeed();
    });
});

closeComposerBtn.addEventListener('click', closeComposer);

tweetTextarea.addEventListener('input', updateCharacterCount);

resetTweetBtn.addEventListener('click', () => {
    if (selectedUpdate) {
        generateDefaultTweet(selectedUpdate);
    }
});

tweetBtn.addEventListener('click', () => {
    if (tweetBtn.disabled) return;
    const tweetText = tweetTextarea.value;
    const tweetUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(tweetText)}`;
    window.open(tweetUrl, '_blank');
});

// Key bindings for keyboard accessibility
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && selectedUpdate) {
        closeComposer();
    }
});

// App Init
document.addEventListener('DOMContentLoaded', () => {
    loadReleaseNotes();
});
