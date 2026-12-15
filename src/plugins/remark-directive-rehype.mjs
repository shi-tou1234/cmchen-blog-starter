/**
 * 把 remark-directive 解析出的容器/叶子/文本指令（:::note、::music 等）挂上 hName/hProperties，
 * 交给 rehypeComponents 按组件名替换为对应卡片/提示框组件；带 directive label 的节点额外打标记。
 */
import { h } from "hastscript";
import { visit } from "unist-util-visit";

export function parseDirectiveNode() {
	return (tree, file) => {
		visit(tree, (node) => {
			if (
				node.type === "containerDirective" ||
				node.type === "leafDirective" ||
				node.type === "textDirective"
			) {
				// biome-ignore lint/suspicious/noAssignInExpressions: <check later>
				const data = node.data || (node.data = {});
				node.attributes = node.attributes || {};
				// leafDirective 等无 children 时 node.children 可能是 undefined
				if (
					Array.isArray(node.children) &&
					node.children.length > 0 &&
					node.children[0].data &&
					node.children[0].data.directiveLabel
				) {
					// Add a flag to the node to indicate that it has a directive label
					node.attributes["has-directive-label"] = true;
				}
				const hast = h(node.name, node.attributes);

				data.hName = hast.tagName;
				data.hProperties = hast.properties;
			}
		});
	};
}
