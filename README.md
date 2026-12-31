# Medical CT Modeling · CT 精细建模

**[直接在浏览器建模](https://zyqazyq-debug.github.io/medical-ct-modeling/) · [保存单文件网页](https://github.com/zyqazyq-debug/medical-ct-modeling/releases/latest/download/ct-browser.html) · [下载合成示例](https://github.com/zyqazyq-debug/medical-ct-modeling/releases/latest/download/synthetic.zip)**

## 不安装软件，从这里开始

1. 打开工作台，选择本机的 DICOM ZIP。网页加载后即可断网。收到文件后，由浏览器在本机读取，模型、病例、标记和检查报告均无需上传。
2. 确认扫描范围和序列。候选序列先按层数排序，同一检查、同一网格及层厚时优先 STANDARD，BONE 留作复核。切换序列前先保存标记。
3. 点击「生成三维模型」预览自动分区。它根据密度和连通性分组，可能拆开一块骨骼或合并相邻骨骼。选「标记分区」后添加分件，在各层骨皮质上点选种子。每个需要保留的独立区域都要有种子。标记 JSON 仅限同一病例同一网格，不能用别的病例套用。
4. 打开「切片」核对标签。网页可导出模型 ZIP、选中的 STL、分色 GLB、当前视图 PNG、报告和带切片的独立查看页。模型包不含原始 DICOM。关闭网页前请保存需要的产物。

**浏览器版范围**　仅测过桌面 Chrome，建议使用电脑。支持标准 ZIP 内带 DICOM 文件头、未压缩小端、16 位单帧规则轴位 CT，最多 1.7 亿体素、420 万候选体素，实际受设备内存限制。无服务端推理和自动解剖命名。网页采用滚动切片滤波、六邻域密度加权最短路径、Marching Cubes、限幅 Taubin 平滑及 BVH 相交筛查。接触面会局部收缩，标签保留处理前的分区。几何检查不验证解剖准确性。与旧脚本的滤波、分件方案、接触面处理和几何检查实现不同，结果不保证逐点一致。

**给能操作网页的 AI**　`用 https://zyqazyq-debug.github.io/medical-ct-modeling/ 建模并导出。`

开发者修改网页后，在 web 目录运行 npm ci、npm test、npm run build。产物为 docs/index.html，终端用户无需 Node、Python、Blender 或安装 Skill。

## 可选的本机脚本版

**安装**　`安装 https://github.com/zyqazyq-debug/medical-ct-modeling`

**使用**　附 CT ZIP，输入 **建模**。

## Windows 安装

[轻量安装包](https://github.com/zyqazyq-debug/medical-ct-modeling/releases/latest/download/medical-ct-modeling.zip) · [脚本版 v1.1.0 含依赖的离线包](https://github.com/zyqazyq-debug/medical-ct-modeling/releases/download/v1.1.0/medical-ct-modeling-win64.zip) · [合成 CT 示例](https://github.com/zyqazyq-debug/medical-ct-modeling/releases/latest/download/synthetic.zip)

1. 准备 Windows x64 和 64 位 Python 3.10。解压到普通目录，双击 **Install.cmd**。无需管理员权限。默认装到 Codex 的技能目录，已有安装会保留。其他兼容助手可用 `Install.cmd --dest "目标技能目录\medical-ct-modeling"`。
2. 安装器自动创建独立环境，按本地 wheels、清华、阿里云、PyPI 的顺序尝试，逐包校验 SHA-256。离线包可复制到无法访问 GitHub 的电脑，运行 `Install.cmd --offline` 限定使用本地依赖。两个包都不含 Python、Chrome、Blender 或 AI 客户端。
3. 双击 **Demo.cmd**。本机生成 48 层双椭球 CT 和两个分件，完成后打开离线页。示例来自数学几何体，无真实病例。结果位置显示在窗口里，默认存于临时目录，请另存需要的产物。
4. 重新加载技能，附上实际 CT 压缩包并输入「建模」。按影像逐例选择种子，不能把演示参数直接用于病例。

**完整检查**需要 Chrome 与 Blender 5.2。缺少时演示仍生成 STL、GLB、HTML，但跳过相应检查和验收压缩包。可在安装后运行 `"%LOCALAPPDATA%\MedicalCT\venv310\Scripts\python.exe" scripts\demo.py --check` 复查环境（在 CMD 中运行）。若已安装旧版，先备份，Git 安装可在原目录运行 `git pull --ff-only`，再从该目录运行安装器。

**手动安装**　将技能目录放入助手支持的路径，在独立 Python 环境执行 `python -m pip install -r requirements.txt`。详见 [建模流程与计划格式](SKILL.md)。

## 怎样导出

打开生成的 index.html，进入「分件」。

- **导出可见 STL** 按当前勾选的分件生成 ZIP，每组一个二进制 STL，附编号对应表。采用 LPS 毫米坐标。网页从 GLB 重建 STL，浮点精度可能与原始 STL 有细微差异。
- **导出全部 GLB** 保存原始分色模型，单位为米，Y 轴朝上。隐藏分件不影响此文件。
- **models.zip** 由本地发布脚本在检查通过后生成，包含原始 STL、GLB、预览图、分件表及报告。完整离线页面另行保存。

## 使用边界

病例文件放在仓库外。脚本在本地执行，发布脚本仅写入本地文件。云端助手读取影像时可能传输数据。离线页面内含 CT 展示切片，模型和报告也可能含敏感信息，分享前请复核。

分组可包含多块骨骼。未分配的连通域会被排除，接触区会局部收缩，扫描边界会封口。几何检查不能替代专业复核。仅用于可视化研究，不作为临床诊断、术前测量或制造依据。

查看器使用 Three.js 和 fflate，许可见 assets 目录。
