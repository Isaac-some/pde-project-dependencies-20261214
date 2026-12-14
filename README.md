# TodoBoard · 项目阻塞

沿着前置任务，查看项目里谁能开工、哪里还在等待。

[打开应用试用室](https://isaac-some.github.io/pde-project-dependencies-20261214/)

- [版本 1](https://isaac-some.github.io/pde-project-dependencies-20261214/v1/) 和 [交互原型](https://isaac-some.github.io/pde-project-dependencies-20261214/v1/prototype/)
- [版本 2](https://isaac-some.github.io/pde-project-dependencies-20261214/v2/) 和 [交互原型](https://isaac-some.github.io/pde-project-dependencies-20261214/v2/prototype/)
- [版本 3](https://isaac-some.github.io/pde-project-dependencies-20261214/v3/) 和 [交互原型](https://isaac-some.github.io/pde-project-dependencies-20261214/v3/prototype/)

## 本地预览

```sh
cd pde-project-dependencies-20261214
python3 -m http.server 8080 --bind 127.0.0.1 --directory public
```

打开 http://127.0.0.1:8080/ 。样例为演示数据。请使用非敏感测试数据。浏览器数据可能在清理后丢失。

推送至 main 后，GitHub Actions 检查静态文件及脚本语法，并发布 public 目录。
