# Medical CT Modeling · CT 精细建模

为支持本地脚本的 AI 助手提供 CT 骨骼分件、网格检查、离线预览与导出。默认按病例制定精细分割方案，需要查看影像并复核种子和边界。适用于轴对齐、等距的单帧 DICOM CT ZIP，支持 2 至 64 组。

[下载 Skill 安装包](https://github.com/zyqazyq-debug/medical-ct-modeling/releases/latest/download/medical-ct-modeling.zip) · [操作步骤与分割计划格式](SKILL.md)

## 安装

将 ZIP 中的 medical-ct-modeling 文件夹解压到助手的技能目录。Codex 也可直接执行以下命令。已有同名目录时先核对版本。

```sh
git clone https://github.com/zyqazyq-debug/medical-ct-modeling.git ~/.codex/skills/medical-ct-modeling
cd ~/.codex/skills/medical-ct-modeling
python -m pip install -r requirements.txt
```

建议使用 Python 3.10 的独立虚拟环境。完整验收还需本机 Chrome 和 Blender 5.2，Blender 命令可使用绝对路径。离线查看器已打包，无需 Node 或医学平台。重新加载技能后，附上 CT 压缩包并输入以下请求。

> 使用 $medical-ct-modeling 精细建模，核对分件并导出 STL、GLB 和离线查看页。

## 怎样导出

打开生成的 index.html，进入「分件」。

- **导出可见 STL** 按当前勾选的分件生成 ZIP，每组一个二进制 STL，附编号对应表。采用 LPS 毫米坐标。网页从 GLB 重建 STL，浮点精度可能与原始 STL 有细微差异。
- **导出全部 GLB** 保存原始分色模型，单位为米，Y 轴朝上。隐藏分件不影响此文件。
- **models.zip** 由本地发布脚本在检查通过后生成，包含原始 STL、GLB、预览图、分件表及报告。完整离线页面另行保存。

## 使用边界

病例文件放在仓库外。脚本在本地执行，发布脚本仅写入本地文件。云端助手读取影像时可能传输数据。离线页面内含 CT 展示切片，模型和报告也可能含敏感信息，分享前请复核。

分组可包含多块骨骼。未分配的连通域会被排除，接触区会局部收缩，扫描边界会封口。几何检查不能替代专业复核。仅用于可视化研究，不作为临床诊断、术前测量或制造依据。

查看器使用 Three.js 和 fflate，许可见 assets 目录。
