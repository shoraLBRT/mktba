import { useEffect, useLayoutEffect, useRef } from 'react';
import type { Editor, JSONContent } from '@tiptap/core';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { Placeholder } from '@tiptap/extensions';
import { useLocale } from '../../../localization/hooks';
import { cn } from '../../../shared/lib/cn';
import { NodeSelection, TextSelection } from '@tiptap/pm/state';
import { firstImageFile, parseImageMarkdown, pastedImageFile, type ImageDetails } from '../imageMarkdown';
import { parseScriptureMarkdown, type ScriptureData } from '../scriptureMarkdown';
import { parseTableMarkdown, type TableData } from '../tableMarkdown';
import { PasteCleanup } from './editorExtensions';
import { documentToMarkdown, markdownToDocument, normalizeMarkdown, RAW_BLOCK, RAW_INLINE } from './markdownDocument';
import { RawMarkdownBlock, RawMarkdownInline } from './rawMarkdown';
import './richTextEditor.css';

/** A toolbar format the rich-text editor applies itself. */
export type RichTextFormat = 'bold' | 'italic' | 'bulletList' | 'orderedList' | 'quote' | 'footnote';

/** What the page asks of the text that has the focus (toolbar, pickers). */
export type RichTextHandle = {
  focus: () => void;
  format: (format: RichTextFormat) => void;
  /** The address of the link at the selection, or null when there is none. */
  linkHref: () => string | null;
  /** Links the selection (or the link at the caret) to `href`; with no selection inserts `href` as linked text. Null removes the link. */
  setLink: (href: string | null) => void;
  /** Links the selection to the article, or inserts its title as linked text; the link text is selected afterwards. */
  insertArticleLink: (article: { title: string; href: string }) => void;
  /** The image the selection is (a clicked image piece), or null. */
  selectedImage: () => ImageDetails | null;
  /**
   * Inserts an image's Markdown (`![alt](url "caption")`, U-08, E-07) as one raw inline piece: in
   * place of the selected image, else in a paragraph of its own at the caret, so a caption shows.
   */
  insertImage: (markdown: string) => void;
  /** The table of the raw Markdown block the caret is in, or null (E-07). */
  tableAtSelection: () => TableData | null;
  /** Puts a table's Markdown in place of the table at the caret, else in a raw block after the caret's block. */
  insertTable: (markdown: string) => void;
  /** The ayah or hadith block of the raw Markdown block the caret is in, or null (E-08). */
  scriptureAtSelection: () => ScriptureData | null;
  /** Puts an ayah or hadith block in place of the one at the caret, else in a raw block after the caret's block. */
  insertScripture: (markdown: string) => void;
  undo: () => void;
  redo: () => void;
};

type RichTextEditorProps = {
  /** The Markdown text. */
  value: string;
  onChange: (value: string) => void;
  onFocus: () => void;
  /** Ctrl/⌘+K: the page opens its link dialog. */
  onRequestLink: () => void;
  /** A key pressed in the text, before the editor handles it; true when the caller took it (the `/` menu). */
  onKeyDown?: (event: KeyboardEvent) => boolean;
  /** An image file pasted or dropped into the text; the selection is already where it goes. */
  onImageFile?: (file: File) => void;
  handleRef: (handle: RichTextHandle | null) => void;
  disabled: boolean;
  placeholder: string;
  className?: string;
};

const nextFootnoteNumber = (markdown: string) =>
  Math.max(0, ...Array.from(markdown.matchAll(/\[\^(\d+)\]/g), (match) => Number(match[1]))) + 1;

/**
 * Puts `markdown` as a raw block in place of the raw block at the caret when `replaces` accepts its
 * text (the table or ayah the dialog was opened with), else after the caret's top-level block — in
 * place of an empty paragraph.
 */
const insertRawBlock = (editor: Editor, markdown: string, replaces: (text: string) => boolean) => {
  const block: JSONContent = { type: RAW_BLOCK, content: [{ type: 'text', text: markdown }] };
  const { $from } = editor.state.selection;
  const chain = editor.chain().focus();
  if ($from.parent.type.name === RAW_BLOCK && replaces($from.parent.textContent)) {
    chain.insertContentAt({ from: $from.before(), to: $from.after() }, block).run();
  } else if ($from.depth === 0) {
    chain.insertContentAt(editor.state.doc.content.size, block).run();
  } else if ($from.node(1).type.name === 'paragraph' && $from.node(1).content.size === 0) {
    chain.insertContentAt({ from: $from.before(1), to: $from.after(1) }, block).run();
  } else {
    chain.insertContentAt($from.after(1), block).run();
  }
};

const createHandle = (editor: Editor): RichTextHandle => ({
  focus: () => {
    editor.commands.focus();
  },
  format: (format) => {
    const chain = editor.chain().focus();
    switch (format) {
      case 'bold':
        chain.toggleBold().run();
        return;
      case 'italic':
        chain.toggleItalic().run();
        return;
      case 'bulletList':
        chain.toggleBulletList().run();
        return;
      case 'orderedList':
        chain.toggleOrderedList().run();
        return;
      case 'quote':
        chain.toggleBlockquote().run();
        return;
      case 'footnote': {
        const number = nextFootnoteNumber(documentToMarkdown(editor.getJSON()));
        const definition = `[^${number}]: `;
        chain.insertContent({ type: RAW_INLINE, attrs: { source: `[^${number}]` } }).run();
        // The definition goes last, before the empty paragraph the editor keeps at the end.
        const { doc } = editor.state;
        const last = doc.lastChild;
        const position = last && last.type.name === 'paragraph' && last.content.size === 0 ? doc.content.size - last.nodeSize : doc.content.size;
        editor
          .chain()
          .insertContentAt(position, { type: RAW_BLOCK, content: [{ type: 'text', text: definition }] })
          .setTextSelection(position + 1 + definition.length)
          .focus()
          .run();
        return;
      }
    }
  },
  linkHref: () => (editor.isActive('link') ? (editor.getAttributes('link').href as string | undefined) ?? null : null),
  setLink: (href) => {
    const chain = editor.chain().focus();
    if (!href) {
      chain.extendMarkRange('link').unsetLink().run();
    } else if (editor.state.selection.empty && !editor.isActive('link')) {
      const linked: JSONContent = { type: 'text', text: href, marks: [{ type: 'link', attrs: { href } }] };
      chain.insertContent(linked).run();
    } else {
      chain.extendMarkRange('link').setLink({ href }).run();
    }
  },
  insertArticleLink: ({ title, href }) => {
    const { from, empty } = editor.state.selection;
    if (!empty) {
      editor.chain().focus().setLink({ href }).run();
      return;
    }
    editor
      .chain()
      .focus()
      .insertContent({ type: 'text', text: title, marks: [{ type: 'link', attrs: { href } }] })
      .setTextSelection({ from, to: from + title.length })
      .run();
  },
  selectedImage: () => {
    const { selection } = editor.state;
    return selection instanceof NodeSelection && selection.node.type.name === RAW_INLINE
      ? parseImageMarkdown(String(selection.node.attrs.source))
      : null;
  },
  insertImage: (markdown) => {
    const image: JSONContent = { type: RAW_INLINE, attrs: { source: markdown } };
    const { selection } = editor.state;
    if (selection instanceof NodeSelection && selection.node.type.name === RAW_INLINE) {
      editor.chain().focus().insertContent(image).run();
      return;
    }
    editor.chain().focus().insertContent([{ type: 'paragraph', content: [image] }]).run();
  },
  tableAtSelection: () => {
    const { $from } = editor.state.selection;
    return $from.parent.type.name === RAW_BLOCK ? parseTableMarkdown($from.parent.textContent) : null;
  },
  insertTable: (markdown) => insertRawBlock(editor, markdown, (text) => parseTableMarkdown(text) !== null),
  scriptureAtSelection: () => {
    const { $from } = editor.state.selection;
    return $from.parent.type.name === RAW_BLOCK ? parseScriptureMarkdown($from.parent.textContent) : null;
  },
  insertScripture: (markdown) => insertRawBlock(editor, markdown, (text) => parseScriptureMarkdown(text) !== null),
  undo: () => {
    editor.chain().focus().undo().run();
  },
  redo: () => {
    editor.chain().focus().redo().run();
  },
});

/**
 * The rich-text editor of one opinion (decision D2): TipTap over the stored Markdown. It holds the
 * text as a document, writes Markdown back on every edit and never on its own — an untouched text,
 * or one edited back to what was loaded, reports exactly the value it was given, so the editor's
 * normalisation does not make an article look changed (E-03, E-02).
 */
export const RichTextEditor = ({
  value,
  onChange,
  onFocus,
  onRequestLink,
  onKeyDown,
  onImageFile,
  handleRef,
  disabled,
  placeholder,
  className,
}: RichTextEditorProps) => {
  const t = useLocale().addArticleEditor.richText;
  const callbacks = useRef({ onChange, onFocus, onKeyDown, onImageFile, handleRef, placeholder });
  useLayoutEffect(() => {
    callbacks.current = { onChange, onFocus, onKeyDown, onImageFile, handleRef, placeholder };
  });

  /** The last value given from outside (loaded, restored, imported, styled by the AI) and its normal form. */
  const external = useRef({ value, normalized: normalizeMarkdown(value) });
  /** The value the editor holds as far as the page knows: the last one given or reported. */
  const current = useRef(value);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        underline: false,
        // Autolink would make the link mark inclusive: text typed after a link would join it.
        link: { openOnClick: false, autolink: false, markdownLinks: true },
      }),
      // The same text as the accessible name, which follows the prop (see ttributes).
      Placeholder.configure({ placeholder: ({ editor: current }) => current.view.dom.getAttribute('aria-label') ?? '' }),
      RawMarkdownBlock.configure({ label: t.rawBlock }),
      RawMarkdownInline.configure({ label: t.rawInline }),
      PasteCleanup,
    ],
    content: markdownToDocument(value),
    editable: !disabled,
    // The admin is rendered only in the browser (clientLoader.hydrate), so the editor exists from the first render.
    immediatelyRender: true,
    shouldRerenderOnTransaction: false,
    editorProps: {
      attributes: () => ({
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-label': callbacks.current.placeholder,
        class: cn('rich-text-editor article-markdown', className),
      }),
      handleKeyDown: (_view, event) => callbacks.current.onKeyDown?.(event) ?? false,
      // An image file goes to the page, which uploads it (U-08); these run before PasteCleanup's paste.
      handlePaste: (_view, event) => {
        const image = pastedImageFile(event.clipboardData);
        const take = callbacks.current.onImageFile;
        if (!image || !take) return false;
        take(image);
        return true;
      },
      handleDrop: (view, event, _slice, moved) => {
        const image = moved ? null : firstImageFile(event.dataTransfer?.files);
        const take = callbacks.current.onImageFile;
        if (!image || !take) return false;
        event.preventDefault();
        const position = view.posAtCoords({ left: event.clientX, top: event.clientY });
        if (position) {
          view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(position.pos))));
        }
        take(image);
        return true;
      },
    },
    onUpdate: ({ editor: updated }) => {
      const markdown = documentToMarkdown(updated.getJSON());
      const next = markdown === external.current.normalized ? external.current.value : markdown;
      if (next !== current.current) {
        current.current = next;
        callbacks.current.onChange(next);
      }
    },
    onFocus: () => callbacks.current.onFocus(),
  });

  useEffect(() => {
    if (value === current.current) {
      return;
    }
    current.current = value;
    external.current = { value, normalized: normalizeMarkdown(value) };
    editor.commands.setContent(markdownToDocument(value), { emitUpdate: false });
  }, [editor, value]);

  useEffect(() => {
    editor.setEditable(!disabled, false);
  }, [editor, disabled]);

  useEffect(() => {
    const register = callbacks.current.handleRef;
    register(createHandle(editor));
    return () => register(null);
  }, [editor]);

  return (
    <div
      onKeyDown={(event) => {
        // Ctrl/⌘+K by the physical key, so it works in any keyboard layout.
        if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.code === 'KeyK') {
          event.preventDefault();
          onRequestLink();
        }
      }}
    >
      <EditorContent editor={editor} />
    </div>
  );
};
