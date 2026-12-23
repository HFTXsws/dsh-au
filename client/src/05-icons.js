    /** 统一消费 Au 设计系统受管 L1 通用图标 Sprite（au-icons-sprite.svg），按 viewBox=256 与 fill=currentColor 清晰渲染。 */
    function AuManagedIcon({ id, size = 16, className = '' }) {
      ensureAuIconSprite();
      const cls = className ? `au-icon ${className}` : 'au-icon';
      const svgProps = {
        className: cls,
        width: size,
        height: size,
        viewBox: '0 0 256 256',
        fill: 'currentColor',
        'aria-hidden': true,
      };
      if (size !== 16) {
        svgProps.style = { width: `${size}px`, height: `${size}px` };
      }
      return h('svg', svgProps, h('use', { href: `#au-icon-${id}` }));
    }

    function SidebarIcon(props) {
      return h(AuManagedIcon, { id: 'settingDevices', size: props?.size ?? 16 });
    }

    /** 使用同一受管方向图标提示设备栏展开与折叠，不依赖字体或 emoji。 */
    function DeviceBarChevron({ expanded = false }) {
      return h(AuManagedIcon, { id: expanded ? 'navChevronUp' : 'navChevronDown', size: 16 });
    }

    /** 三横线只表示工具展开入口，与工作台的统一菜单图标区分。 */
    function ToolbarMenuIcon() {
      return h(AuManagedIcon, { id: 'navMenu', size: 16 });
    }
    function CommandMenuIcon() {
      return h(AuManagedIcon, { id: 'auLayoutGrid', size: 16 });
    }
    /** 收藏：左栏「常用扩展」用，与顶栏同一套 16px Au 受管图标语言。 */
    function StarIcon() {
      return h(AuManagedIcon, { id: 'miaoFavorite', size: 16 });
    }
    function ServicesIcon() {
      return h(AuManagedIcon, { id: 'settingMemory', size: 16 });
    }
    /** 插件管理：顶栏与左栏共用同一枚受管模块包图标。 */
    function PluginIcon() {
      return h(AuManagedIcon, { id: 'aiContextPack', size: 16 });
    }
    /** 模型管理总入口：统一消费 Au 受管 AI 图标，供多厂商聚合页签使用。 */
    function ModelHubIcon() {
      return h(AuManagedIcon, { id: 'aiPersona', size: 16 });
    }
    function LanIcon() {
      return h(AuManagedIcon, { id: 'auWifi', size: 16 });
    }
    function RemoteListIcon() {
      return h(AuManagedIcon, { id: 'miaoCatalog', size: 16 });
    }
    function RemoteMonitorIcon() {
      return h(AuManagedIcon, { id: 'settingDevices', size: 10 });
    }
    function AddRemoteIcon() {
      return h(AuManagedIcon, { id: 'actionAdd', size: 16 });
    }
    function RefreshIcon(props) {
      return h(AuManagedIcon, { id: 'actionRefresh', size: 16, className: props?.className || '' });
    }
    function ExtensionIcon() {
      return h(AuManagedIcon, { id: 'auOverlayWindow', size: 16 });
    }
    /** 主题调色板图标：顶栏主题入口用，与其余 16px Au 受管图标一致。 */
    function ThemeIcon() {
      return h(AuManagedIcon, { id: 'settingTheme', size: 16 });
    }
    /** 侧边栏「DSH AU」入口默认占位图标；实际运行时由 16-entry.js 挂载同源 DshAuBrandIcon。 */
    function SidebarWorkbenchIcon(props) {
      return h(AuManagedIcon, { id: 'settingGeneral', size: props?.size ?? 16 });
    }

